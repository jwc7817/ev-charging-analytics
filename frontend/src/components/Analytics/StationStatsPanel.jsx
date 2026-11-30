import React, { useMemo } from 'react';

export default function StationStatsPanel({ stations = [] }) {
  const stats = useMemo(() => {
    const total = stations.length;
    if (total === 0) {
      return null;
    }

    let dcFastCount = 0;
    let totalCapacityKw = 0;
    const stateCounts = {};
    const tiers = [
  { label: '< 20 kW', count: 0, color: '#64748b' },      // Slate 500
  { label: '20 – 99 kW', count: 0, color: '#94a3b8' },             // Slate 400
  { label: '100 – 249 kW', count: 0, color: '#cbd5e1' },           // Slate 300
  { label: '250+ kW', count: 0, color: '#f8fafc' },   // Slate 50
];

    for (let i = 0; i < total; i++) {
      const s = stations[i];
      const cap = Number(s.total_capacity_kw) || 0;
      const isDcFast = (Number(s.ev_dc_fast_num) || 0) > 0;

      if (isDcFast) dcFastCount++;
      totalCapacityKw += cap;

      if (cap < 20) tiers[0].count++;
      else if (cap < 100) tiers[1].count++;
      else if (cap < 250) tiers[2].count++;
      else tiers[3].count++;

      if (s.state) {
        stateCounts[s.state] = (stateCounts[s.state] || 0) + 1;
      }
    }

    const standardCount = total - dcFastCount;
    const dcFastPct = ((dcFastCount / total) * 100).toFixed(1);
    const standardPct = (100 - Number(dcFastPct)).toFixed(1);
    const avgCapacityKw = (totalCapacityKw / total).toFixed(1);
    const totalCapacityMw = (totalCapacityKw / 1000).toFixed(1);

    const topStates = Object.entries(stateCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    const maxTierCount = Math.max(...tiers.map((t) => t.count), 1);
    const maxStateCount = topStates.length > 0 ? topStates[0][1] : 1;

    return {
      total,
      dcFastCount,
      standardCount,
      dcFastPct,
      standardPct,
      avgCapacityKw,
      totalCapacityMw,
      tiers,
      maxTierCount,
      topStates,
      maxStateCount,
    };
  }, [stations]);

  if (!stats) return null;

  return (
    <div
      style={{
        background: '#0f172a',
        borderBottom: '1px solid #334155',
        padding: '12px 20px',
        color: '#f8fafc',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      {/* Row 1: 4 Summary KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: '12px',
        }}
      >
        <KpiCard
          label="Visible Stations"
          value={stats.total.toLocaleString()}
        //   accent="#38bdf8"
        />
        <KpiCard
          label="DC Fast Share"
          value={`${stats.dcFastPct}%`}
        //   subtext={`${stats.dcFastCount.toLocaleString()} stations`}
        //   accent="#ef4444"
        />
        <KpiCard
          label="Total Grid Capacity"
          value={`${Number(stats.totalCapacityMw).toLocaleString()} MW`}
        //   subtext={`${Math.round(stats.totalCapacityMw * 1000).toLocaleString()} kW total`}
        //   accent="#34d399"
        />
        <KpiCard
          label="Avg Power / Station"
          value={`${stats.avgCapacityKw} kW`}
        //   subtext="Across active selection"
        //   accent="#fbbf24"
        />
      </div>

      {/* Row 2: Compact Charts Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: stats.topStates.length > 1 ? '1fr 1fr 1fr' : '1fr 1fr',
          gap: '16px',
          background: '#1e293b',
          padding: '10px 14px',
          borderRadius: '8px',
          border: '1px solid #334155',
        }}
      >
        {/* Chart 1: Charger Type Split */}
        <div>
          <div style={{ fontSize: '11px', fontWeight: 600, color: '#cbd5e1', marginBottom: '8px' }}>
            Charger Type Split
          </div>
          <div
            style={{
              display: 'flex',
              height: '12px',
              borderRadius: '6px',
              overflow: 'hidden',
              background: '#0f172a',
              marginBottom: '8px',
            }}
          >
            <div
              style={{ width: `${stats.dcFastPct}%`, background: '#ef4444' }}
              title={`DC Fast: ${stats.dcFastCount}`}
            />
            <div
              style={{ width: `${stats.standardPct}%`, background: '#3b82f6' }}
              title={`Standard: ${stats.standardCount}`}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#94a3b8' }}>
            <span>
              <strong style={{ color: '#ef4444' }}>DC Fast:</strong> {stats.dcFastCount.toLocaleString()} ({stats.dcFastPct}%)
            </span>
            <span>
              <strong style={{ color: '#3b82f6' }}>Standard:</strong> {stats.standardCount.toLocaleString()} ({stats.standardPct}%)
            </span>
          </div>
        </div>

        {/* Chart 2: Power Capacity Distribution */}
        <div>
          <div style={{ fontSize: '11px', fontWeight: 600, color: '#cbd5e1', marginBottom: '6px' }}>
            Capacity Distribution
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {stats.tiers.map((tier) => {
              const widthPct = (tier.count / stats.total) * 100;
              return (
                <div key={tier.label} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px' }}>
                  <span style={{ width: '115px', color: '#94a3b8', whiteSpace: 'nowrap' }}>{tier.label}</span>
                  <div style={{ flex: 1, height: '6px', background: '#0f172a', borderRadius: '3px', overflow: 'hidden' }}>
                    <div style={{ width: `${widthPct}%`, height: '100%', background: tier.color }} />
                  </div>
                  <span style={{ width: '42px', textAlign: 'right', color: '#e2e8f0' }}>
                    {tier.count.toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Chart 3: Top States (Shown when >1 state is present) */}
        {stats.topStates.length > 1 && (
          <div>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#cbd5e1', marginBottom: '6px' }}>
              Top States in Selection
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {stats.topStates.map(([stateCode, count]) => {
                const widthPct = (count / stats.maxStateCount) * 100;
                return (
                  <div key={stateCode} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px' }}>
                    <span style={{ width: '28px', fontWeight: 600, color: '#e2e8f0' }}>{stateCode}</span>
                    <div style={{ flex: 1, height: '6px', background: '#0f172a', borderRadius: '3px', overflow: 'hidden' }}>
                      <div style={{ width: `${widthPct}%`, height: '100%', background: '#38bdf8' }} />
                    </div>
                    <span style={{ width: '48px', textAlign: 'right', color: '#94a3b8' }}>
                      {count.toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function KpiCard({ label, value, subtext, accent }) {
  return (
    <div
      style={{
        background: '#1e293b',
        border: '1px solid #334155',
        borderLeft: `3px solid ${accent}`,
        borderRadius: '6px',
        padding: '8px 12px',
      }}
    >
      <div style={{ fontSize: '11px', color: '#94a3b8', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontSize: '18px', fontWeight: 700, color: '#f8fafc' }}>{value}</div>
      {subtext && <div style={{ fontSize: '10px', color: '#64748b', marginTop: '2px' }}>{subtext}</div>}
    </div>
  );
}