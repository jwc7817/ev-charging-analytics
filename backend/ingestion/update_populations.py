import os
import sys
import time
import logging
from pathlib import Path
import requests
from sqlalchemy import text

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from db.connection import get_engine

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger(__name__)

ACS_URL = "https://api.census.gov/data/2023/acs/acs5"
HEADERS = {"User-Agent": "Mozilla/5.0"}

def update_all_tract_populations():
    engine = get_engine()
    api_key = os.getenv("CENSUS_API_KEY")

    if not api_key or api_key == "DEMO_KEY":
        raise ValueError("Set CENSUS_API_KEY (or a valid api.data.gov NREL_API_KEY) in your .env file.")

    with engine.connect() as conn:
        state_fips_list = [
            row[0] for row in conn.execute(text("SELECT DISTINCT statefp FROM census_tracts ORDER BY statefp;"))
        ]

    logger.info(f"Fetching ACS 5-year tract populations for {len(state_fips_list)} jurisdictions...")

    for fips in state_fips_list:
        params = {
            "get": "B01003_001E",
            "for": "tract:*",
            "in": f"state:{fips}",
            "key": api_key
        }
        try:
            resp = requests.get(ACS_URL, params=params, headers=HEADERS, timeout=30)
            if resp.status_code != 200 or not resp.text.strip().startswith("["):
                logger.error(f"statefp={fips} HTTP {resp.status_code}: {resp.text[:200]}")
                continue

            rows = resp.json()
            updates = []
            for pop_str, st, cnty, trct in rows[1:]:
                geoid = f"{st}{cnty}{trct}"
                pop = int(pop_str) if pop_str is not None and int(pop_str) >= 0 else 0
                updates.append({"geoid": geoid, "pop": pop})

            with engine.begin() as conn:
                conn.execute(
                    text("""
                        UPDATE census_tracts AS ct
                        SET population = v.pop
                        FROM (
                            SELECT 
                                unnest(CAST(:geoids AS varchar[])) AS geoid,
                                unnest(CAST(:pops AS integer[])) AS pop
                        ) AS v
                        WHERE ct.geoid = v.geoid;
                    """),
                    {
                        "geoids": [u["geoid"] for u in updates],
                        "pops": [u["pop"] for u in updates]
                    }
                )

            logger.info(f"Updated {len(updates)} tracts for statefp={fips}.")
            time.sleep(0.25)

        except Exception as e:
            logger.error(f"Failed to update populations for statefp={fips}: {e}")

    logger.info("Refreshing mv_census_tract_accessibility...")
    with engine.begin() as conn:
        conn.execute(text("REFRESH MATERIALIZED VIEW mv_census_tract_accessibility;"))

    logger.info("Population update and Materialized View refresh complete!")

if __name__ == "__main__":
    update_all_tract_populations()