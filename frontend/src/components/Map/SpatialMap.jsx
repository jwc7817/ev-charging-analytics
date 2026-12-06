import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const DEFAULT_CENTER = [39.8283, -98.5795];
const DEFAULT_ZOOM = 4;

const COLORS = {
  dcFast: '#ef4444',
  standard: '#3b82f6',
};

const SIZE_SAMPLES = [
  { label: '10 kW', kw: 10 },
  { label: '50 kW', kw: 50 },
  { label: '250+ kW', kw: 250 },
];

// Shared radius formula so canvas markers and legend circles match 1:1
function getStationRadius(capacityKw) {
  const cap = Number(capacityKw) || 1;
  // const cap = 10;
  return Math.max(2.5, Math.log10(Math.max(1, cap))*2);
}

// Parse station coordinates from multiple schema formats
function extractCoords(station) {
  let lat, lon;
  if (station.latitude !== undefined && station.longitude !== undefined) {
    lat = parseFloat(station.latitude);
    lon = parseFloat(station.longitude);
  } else if (station.lat !== undefined && station.lng !== undefined) {
    lat = parseFloat(station.lat);
    lon = parseFloat(station.lng);
  } else if (station.geometry?.coordinates) {
    lon = parseFloat(station.geometry.coordinates[0]);
    lat = parseFloat(station.geometry.coordinates[1]);
  } else if (station.st_y !== undefined && station.st_x !== undefined) {
    lat = parseFloat(station.st_y);
    lon = parseFloat(station.st_x);
  }

  if (isNaN(lat) || isNaN(lon) || lat === 0 || lon === 0) return null;
  return { lat, lon };
}

// Custom single-canvas Leaflet Layer (zero L.circleMarker overhead)
const FastStationCanvasLayer = L.Layer.extend({
  initialize(onSelectRef) {
    this._points = [];
    this._visiblePoints = [];
    this._onSelectRef = onSelectRef;
    this._isPointer = false;
    this._hoverRaf = null;
  },

  setPoints(points) {
    this._points = points;
    this._redraw();
  },

  onAdd(map) {
    this._map = map;
    this._canvas = L.DomUtil.create('canvas', 'leaflet-zoom-animated');
    this._canvas.style.pointerEvents = 'none';

    const size = map.getSize();
    this._canvas.width = size.x;
    this._canvas.height = size.y;

    map.getPanes().overlayPane.appendChild(this._canvas);

    map.on('moveend zoomend resize', this._reset, this);
    map.on('click', this._handleClick, this);
    map.on('mousemove', this._handleMouseMove, this);
    this._reset();
  },

  onRemove(map) {
    if (this._hoverRaf) cancelAnimationFrame(this._hoverRaf);
    map.getContainer().style.cursor = '';
    L.DomUtil.remove(this._canvas);
    map.off('moveend zoomend resize', this._reset, this);
    map.off('click', this._handleClick, this);
    map.off('mousemove', this._handleMouseMove, this);
  },

  _reset() {
    if (!this._map || !this._canvas) return;
    const topLeft = this._map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(this._canvas, topLeft);

    const size = this._map.getSize();
    const dpr = window.devicePixelRatio || 1;
    this._canvas.width = size.x * dpr;
    this._canvas.height = size.y * dpr;
    this._canvas.style.width = `${size.x}px`;
    this._canvas.style.height = `${size.y}px`;

    this._redraw();
  },

  _redraw() {
    if (!this._map || !this._canvas) return;

    const ctx = this._canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const size = this._map.getSize();

    const zoom = this._map.getZoom();
    const zoomScale = zoom <= 5 ? 0.55 : zoom <= 7 ? 0.75 : 1.0;
    ctx.globalAlpha = zoom <= 6 ? 0.5 : 0.75;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);

    const bounds = this._map.getBounds().pad(0.05);
    const visible = [];

    // Project visible points once per pan/zoom and cache screen coordinates
    for (let i = 0; i < this._points.length; i++) {
      const p = this._points[i];
      if (!bounds.contains([p.lat, p.lon])) continue;

      const pt = this._map.latLngToContainerPoint([p.lat, p.lon]);
      const hitRadius = Math.max(p.radius + 4, 8);
      visible.push({
        x: pt.x,
        y: pt.y,
        radius: p.radius,
        isDCFast: p.isDCFast,
        hitRadiusSq: hitRadius * hitRadius,
        raw: p.raw,
      });
    }

    this._visiblePoints = visible;

    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;

    // Pass 1: DC Fast
    ctx.fillStyle = COLORS.dcFast;
    ctx.strokeStyle = COLORS.dcFast;
    ctx.beginPath();
    for (let i = 0; i < visible.length; i++) {
      const p = visible[i];
      if (!p.isDCFast) continue;
      ctx.moveTo(p.x + p.radius, p.y);
      ctx.arc(p.x, p.y, p.radius * zoomScale, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
    
    // Pass 2: Level 2 / Standard
    ctx.fillStyle = COLORS.standard;
    ctx.strokeStyle = COLORS.standard;
    ctx.beginPath();
    for (let i = 0; i < visible.length; i++) {
      const p = visible[i];
      if (p.isDCFast) continue;
      ctx.moveTo(p.x + p.radius, p.y);
      ctx.arc(p.x, p.y, p.radius * zoomScale, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();

    
  },

  _findStationAt(pt) {
    const visible = this._visiblePoints;
    let closestStation = null;
    let minDistSq = Infinity;

    for (let i = 0; i < visible.length; i++) {
      const p = visible[i];
      const dx = p.x - pt.x;
      const dy = p.y - pt.y;
      const distSq = dx * dx + dy * dy;

      if (distSq <= p.hitRadiusSq && distSq < minDistSq) {
        minDistSq = distSq;
        closestStation = p.raw;
      }
    }
    return closestStation;
  },

  _handleMouseMove(e) {
    if (this._hoverRaf || this._visiblePoints.length === 0) return;

    const pt = e.containerPoint;
    this._hoverRaf = requestAnimationFrame(() => {
      this._hoverRaf = null;
      if (!this._map) return;

      const hit = this._findStationAt(pt) !== null;
      if (hit !== this._isPointer) {
        this._isPointer = hit;
        this._map.getContainer().style.cursor = hit ? 'pointer' : '';
      }
    });
  },

  _handleClick(e) {
    const callback = this._onSelectRef.current;
    if (!callback || this._visiblePoints.length === 0) return;

    const closestStation = this._findStationAt(e.containerPoint);
    if (closestStation) {
      callback(closestStation);
    }
  },
});

function MapLegend() {
  return (
    <div
      style={{
        position: 'absolute',
        top: '12px',
        right: '12px',
        zIndex: 1000,
        backgroundColor: 'rgba(15, 23, 42, 0.9)',
        backdropFilter: 'blur(6px)',
        border: '1px solid rgba(148, 163, 184, 0.25)',
        borderRadius: '8px',
        padding: '10px 12px',
        color: '#f8fafc',
        fontSize: '12px',
        pointerEvents: 'auto',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.35)',
      }}
    >
      {/* Charger Type (Color) */}
      <div style={{ fontWeight: 600, marginBottom: '6px', color: '#cbd5e1' }}>
        Charger Type
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              width: '10px',
              height: '10px',
              borderRadius: '50%',
              backgroundColor: 'rgba(239, 68, 68, 0.75)',
              border: `1px solid ${COLORS.dcFast}`,
              display: 'inline-block',
            }}
          />
          <span>DC Fast Charger</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              width: '10px',
              height: '10px',
              borderRadius: '50%',
              backgroundColor: 'rgba(59, 130, 246, 0.75)',
              border: `1px solid ${COLORS.standard}`,
              display: 'inline-block',
            }}
          />
          <span>Level 2 / Standard</span>
        </div>
      </div>

      {/* Total Capacity (Size) */}
      <div style={{ fontWeight: 600, marginBottom: '6px', color: '#cbd5e1' }}>
        Total Capacity
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px' }}>
        {SIZE_SAMPLES.map(({ label, kw }) => {
          const diameter = Math.round(getStationRadius(kw) * 2);
          return (
            <div
              key={kw}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <span
                style={{
                  width: `${diameter}px`,
                  height: `${diameter}px`,
                  borderRadius: '50%',
                  backgroundColor: 'rgba(148, 163, 184, 0.5)',
                  border: '1px solid #94a3b8',
                  display: 'inline-block',
                }}
              />
              <span style={{ fontSize: '11px', color: '#94a3b8' }}>{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function SpatialMap({ stations = [], onSelectStation }) {
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const canvasLayerRef = useRef(null);

  const onSelectStationRef = useRef(onSelectStation);
  onSelectStationRef.current = onSelectStation;

  // 1. Initialize Leaflet Map + Single Custom Canvas Layer
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    const map = L.map(mapRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 18,
    }).addTo(map);

    const canvasLayer = new FastStationCanvasLayer(onSelectStationRef).addTo(map);

    mapInstanceRef.current = map;
    canvasLayerRef.current = canvasLayer;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      canvasLayerRef.current = null;
    };
  }, []);

  // 2. Preprocess & Push Points to Canvas Layer in One Batch
  useEffect(() => {
    const map = mapInstanceRef.current;
    const canvasLayer = canvasLayerRef.current;
    if (!map || !canvasLayer) return;

    if (!stations || stations.length === 0) {
      canvasLayer.setPoints([]);
      return;
    }

    const bounds = L.latLngBounds();
    const parsedPoints = [];

    for (let i = 0; i < stations.length; i++) {
      const station = stations[i];
      const coords = extractCoords(station);
      if (!coords) continue;

      parsedPoints.push({
        lat: coords.lat,
        lon: coords.lon,
        isDCFast: station.ev_dc_fast_num > 0,
        radius: getStationRadius(station.total_capacity_kw),
        raw: station,
      });

      bounds.extend([coords.lat, coords.lon]);
    }

    canvasLayer.setPoints(parsedPoints);

    if (parsedPoints.length > 0 && parsedPoints.length < 100000) {
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 12 });
    }
  }, [stations]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div
        ref={mapRef}
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: '#0f172a',
        }}
      />
      <MapLegend />
    </div>
  );
}