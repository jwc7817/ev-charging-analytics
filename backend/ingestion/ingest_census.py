import os
import sys
from pathlib import Path
import time

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import logging
import geopandas as gpd
from sqlalchemy import text
from db.connection import get_engine

logger = logging.getLogger("uvicorn")

# All 50 States + DC (excluding '06' if already loaded, or checked dynamically below)
STATE_FIPS_CODES = [
    "01", "02", "04", "05", "06", "08", "09", "10", "11", "12",
    "13", "15", "16", "17", "18", "19", "20", "21", "22", "23",
    "24", "25", "26", "27", "28", "29", "30", "31", "32", "33",
    "34", "35", "36", "37", "38", "39", "40", "41", "42", "44",
    "45", "46", "47", "48", "49", "50", "51", "53", "54", "55", "56"
]

def ingest_all_states():
    engine = get_engine()
    
    # Check which states are already loaded so we don't duplicate or crash on PK
    with engine.connect() as conn:
        existing = {row[0] for row in conn.execute(text("SELECT DISTINCT statefp FROM census_tracts;"))}
    
    logger.info(f"Already loaded states: {sorted(existing)}")

    for fips in STATE_FIPS_CODES:
        if fips in existing:
            logger.info(f"Skipping statefp={fips} (already loaded).")
            continue

        url = f"https://www2.census.gov/geo/tiger/TIGER2023/TRACT/tl_2023_{fips}_tract.zip"
        try:
            logger.info(f"Ingesting statefp={fips} from {url}...")
            gdf = gpd.read_file(url)
            if gdf.crs != "EPSG:4326":
                gdf = gdf.to_crs(epsg=4326)

            gdf = gdf.rename(columns={
                "GEOID": "geoid",
                "STATEFP": "statefp",
                "COUNTYFP": "countyfp",
                "TRACTCE": "tractce",
                "NAME": "name",
                "ALAND": "land_area_sqm",
                "geometry": "geom"
            })
            gdf = gdf.set_geometry("geom")

            if "population" not in gdf.columns:
                gdf["population"] = 4000

            selected_cols = ["geoid", "statefp", "countyfp", "tractce", "name", "population", "land_area_sqm", "geom"]
            gdf[selected_cols].to_postgis(
                name="census_tracts",
                con=engine,
                if_exists="append",
                index=False,
                chunksize=1000
            )
            logger.info(f"Loaded {len(gdf)} tracts for statefp={fips}.")
            # time.sleep(0.5)  # Polite delay to Census servers
        except Exception as e:
            logger.error(f"Failed to ingest statefp={fips}: {e}")

    # Refresh the materialized view once after all states finish
    logger.info("Refreshing mv_census_tract_accessibility...")
    with engine.begin() as conn:
        conn.execute(text("REFRESH MATERIALIZED VIEW mv_census_tract_accessibility;"))
    logger.info("All states ingested and Materialized View refreshed!")

if __name__ == "__main__":
    ingest_all_states()