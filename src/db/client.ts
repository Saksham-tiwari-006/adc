import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { CONFIG } from "../config";
import { ensureSchema } from "./schema";

fs.mkdirSync(path.dirname(CONFIG.dbPath), { recursive: true });

export const db = new Database(CONFIG.dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
ensureSchema(db);
