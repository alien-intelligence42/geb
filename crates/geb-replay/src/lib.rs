use geb_protocol::ReplayFrame;
use rusqlite::{params, Connection};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::Path;
pub struct Store {
    conn: Connection,
}
impl Store {
    pub fn open(path: impl AsRef<Path>) -> rusqlite::Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,state TEXT NOT NULL); CREATE TABLE IF NOT EXISTS events(run_id TEXT NOT NULL,seq INTEGER NOT NULL,payload TEXT NOT NULL,hash TEXT NOT NULL,PRIMARY KEY(run_id,seq));")?;
        Ok(Self { conn })
    }
    pub fn load(&self) -> rusqlite::Result<Vec<String>> {
        let mut s = self.conn.prepare("SELECT state FROM sessions")?;
        let rows = s.query_map([], |r| r.get(0))?.collect();
        rows
    }
    pub fn save(&mut self, id: &str, state: &Value, frame: &ReplayFrame) -> rusqlite::Result<()> {
        let tx = self.conn.transaction()?;
        let previous: String = tx
            .query_row(
                "SELECT hash FROM events WHERE run_id=?1 ORDER BY seq DESC LIMIT 1",
                [id],
                |r| r.get(0),
            )
            .unwrap_or_default();
        let payload = serde_json::to_string(frame).expect("serialize frame");
        let hash = format!("{:x}", Sha256::digest(format!("{previous}{payload}")));
        tx.execute(
            "INSERT INTO events(run_id,seq,payload,hash) VALUES(?1,?2,?3,?4)",
            params![id, frame.seq, payload, hash],
        )?;
        tx.execute("INSERT INTO sessions(id,state) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET state=excluded.state",params![id,state.to_string()])?;
        tx.commit()
    }
    pub fn checkpoint(&self, id: &str, state: &Value) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE sessions SET state=?2 WHERE id=?1",
            params![id, state.to_string()],
        )?;
        Ok(())
    }
    pub fn replay(&self, id: &str) -> Result<Value, String> {
        let mut s = self
            .conn
            .prepare("SELECT payload,hash FROM events WHERE run_id=?1 ORDER BY seq")
            .map_err(|e| e.to_string())?;
        let rows = s
            .query_map([id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?;
        let mut previous = String::new();
        let mut frames = vec![];
        for row in rows {
            let (payload, hash) = row.map_err(|e| e.to_string())?;
            let expected = format!("{:x}", Sha256::digest(format!("{previous}{payload}")));
            if hash != expected {
                return Err("事件日志完整性检查失败".into());
            }
            previous = hash;
            frames.push(serde_json::from_str::<Value>(&payload).map_err(|e| e.to_string())?);
        }
        Ok(
            serde_json::json!({"run_id":id,"integrity":"sha256-chain-valid","head_hash":previous,"frames":frames}),
        )
    }
}
