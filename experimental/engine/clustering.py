import sqlite3
import numpy as np
import sys
from sklearn.cluster import KMeans

# Connect to the SQLite DB (adjust path if needed when run via Cron)
DB_PATH = '../backend/antigravity.db'

def get_user_data(handle):
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    # Fetch all submissions features for this user
    cursor.execute("""
        SELECT time_taken_sec, idle_gaps_count, edit_churn_score, burst_submit_flag 
        FROM submissions_features 
        WHERE cf_handle = ?
    """, (handle,))
    
    rows = cursor.fetchall()
    conn.close()
    return rows

def cluster_archetype(handle):
    rows = get_user_data(handle)
    if len(rows) < 3:
        print(f"Not enough data to cluster {handle}. Need at least 3 sessions.")
        return

    # Prepare feature matrix: [time_taken, idle_gaps, churn, burst_ratio]
    X = np.array(rows)
    
    # Normally we would train K-Means on ALL users to find global archetypes.
    # For Phase 3, we simulate the global cluster centroids for demonstration:
    # Cluster 0: "Planner" - High idle gaps (thinking), low churn, normal time
    # Cluster 1: "Trial-and-Error" - High churn, high burst submits, low idle
    # Cluster 2: "Sprinter" - Low time, low idle, low churn
    
    # Fit K-Means on the user's own data to find their dominant mode
    # In production, load pre-trained global scaler and kmeans model
    kmeans = KMeans(n_clusters=3, random_state=42, n_init=10)
    
    if len(X) >= 3:
        try:
            kmeans.fit(X)
            # Find the center closest to the user's average vector
            user_avg = np.mean(X, axis=0)
            dominant_cluster = kmeans.predict([user_avg])[0]
            
            archetypes = ["Planner", "Trial-and-Error", "Sprinter"]
            
            # Save the result back to user_kv (simulate profile tagging)
            conn = sqlite3.connect(DB_PATH)
            c = conn.cursor()
            
            # Simple heuristic mapping based on average churn
            # (In reality, compare user_avg against global cluster centroids)
            avg_churn = user_avg[2]
            avg_burst = user_avg[3]
            avg_idle = user_avg[1]
            
            archetype = "Balanced"
            if avg_churn > 5.0 or avg_burst > 0.5:
                archetype = "Trial-and-Error"
            elif avg_idle > 3.0:
                archetype = "Planner"
            elif user_avg[0] < 600:
                archetype = "Sprinter"
                
            c.execute("""
                INSERT INTO user_kv (user_id, key, value) 
                SELECT id, 'archetype', ? FROM users WHERE cf_handle = ?
                ON CONFLICT(user_id, key) DO UPDATE SET value=excluded.value
            """, (archetype, handle))
            conn.commit()
            conn.close()
            
            print(f"[Clustering] Assigned Archetype '{archetype}' to user {handle}")
        except Exception as e:
            print("Clustering failed:", e)

if __name__ == '__main__':
    if len(sys.argv) > 1:
        cluster_archetype(sys.argv[1])
    else:
        print("Usage: python clustering.py <cf_handle>")
