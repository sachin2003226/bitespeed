import express, { Request, Response } from "express";
import initSqlJs, { Database } from "sql.js";
import fs from "fs";
import path from "path";

const app = express();
app.use(express.json());

const DB_PATH = path.join(__dirname, "../contacts.db");

let db: Database;

async function initDb() {
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS Contact (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phoneNumber TEXT,
      email TEXT,
      linkedId INTEGER,
      linkPrecedence TEXT NOT NULL CHECK(linkPrecedence IN ('primary', 'secondary')),
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
      deletedAt TEXT
    );
  `);

  saveDb();
}

function saveDb() {
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

interface Contact {
  id: number;
  phoneNumber: string | null;
  email: string | null;
  linkedId: number | null;
  linkPrecedence: "primary" | "secondary";
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

function queryAll(sql: string, params: (string | number | null)[] = []): Contact[] {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: Contact[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject() as unknown as Contact;
    row.id = Number(row.id);
    if (row.linkedId !== null) row.linkedId = Number(row.linkedId);
    rows.push(row);
  }
  stmt.free();
  return rows;
}

function queryRun(sql: string, params: (string | number | null)[] = []): void {
  db.run(sql, params);
  saveDb();
}

function getLastInsertId(): number {
  const result = db.exec("SELECT last_insert_rowid()");
  return Number(result[0].values[0][0]);
}

function getContactsByEmailOrPhone(email: string | null, phoneNumber: string | null): Contact[] {
  const conditions: string[] = [];
  const params: (string | null)[] = [];
  if (email) { conditions.push("email = ?"); params.push(email); }
  if (phoneNumber) { conditions.push("phoneNumber = ?"); params.push(phoneNumber); }
  if (conditions.length === 0) return [];
  return queryAll(
    `SELECT * FROM Contact WHERE (${conditions.join(" OR ")}) AND deletedAt IS NULL ORDER BY createdAt ASC`,
    params
  );
}

function getAllLinkedContacts(primaryId: number): Contact[] {
  return queryAll(
    `SELECT * FROM Contact WHERE (id = ? OR linkedId = ?) AND deletedAt IS NULL ORDER BY createdAt ASC`,
    [primaryId, primaryId]
  );
}

function getPrimaryContact(contact: Contact): Contact {
  if (contact.linkPrecedence === "primary") return contact;
  return queryAll(`SELECT * FROM Contact WHERE id = ?`, [contact.linkedId!])[0];
}

app.post("/identify", (req: Request, res: Response) => {
  const { email, phoneNumber } = req.body as { email?: string | null; phoneNumber?: string | null };
  const emailVal = email || null;
  const phoneVal = phoneNumber ? String(phoneNumber) : null;

  if (!emailVal && !phoneVal) {
    return res.status(400).json({ error: "email or phoneNumber is required" });
  }

  const matchingContacts = getContactsByEmailOrPhone(emailVal, phoneVal);

  if (matchingContacts.length === 0) {
    queryRun(
      `INSERT INTO Contact (phoneNumber, email, linkedId, linkPrecedence, createdAt, updatedAt)
       VALUES (?, ?, NULL, 'primary', datetime('now'), datetime('now'))`,
      [phoneVal, emailVal]
    );
    const newId = getLastInsertId();
    return res.json({
      contact: {
        primaryContatctId: newId,
        emails: emailVal ? [emailVal] : [],
        phoneNumbers: phoneVal ? [phoneVal] : [],
        secondaryContactIds: [],
      },
    });
  }

  const primaryIds = new Set<number>();
  for (const c of matchingContacts) {
    primaryIds.add(getPrimaryContact(c).id);
  }

  let primaryIds_arr = Array.from(primaryIds);

  if (primaryIds_arr.length > 1) {
    const primaries = primaryIds_arr
      .map((id) => queryAll(`SELECT * FROM Contact WHERE id = ?`, [id])[0])
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));

    const truePrimary = primaries[0];
    for (let i = 1; i < primaries.length; i++) {
      queryRun(
        `UPDATE Contact SET linkedId = ?, linkPrecedence = 'secondary', updatedAt = datetime('now') WHERE id = ?`,
        [truePrimary.id, primaries[i].id]
      );
      queryRun(
        `UPDATE Contact SET linkedId = ?, updatedAt = datetime('now') WHERE linkedId = ?`,
        [truePrimary.id, primaries[i].id]
      );
    }
    primaryIds_arr = [truePrimary.id];
  }

  const primaryId = primaryIds_arr[0];
  const allLinked = getAllLinkedContacts(primaryId);
  const existingEmails = new Set(allLinked.map((c) => c.email).filter(Boolean));
  const existingPhones = new Set(allLinked.map((c) => c.phoneNumber).filter(Boolean));

  if ((emailVal && !existingEmails.has(emailVal)) || (phoneVal && !existingPhones.has(phoneVal))) {
    queryRun(
      `INSERT INTO Contact (phoneNumber, email, linkedId, linkPrecedence, createdAt, updatedAt)
       VALUES (?, ?, ?, 'secondary', datetime('now'), datetime('now'))`,
      [phoneVal, emailVal, primaryId]
    );
  }

  const finalContacts = getAllLinkedContacts(primaryId);
  const primary = finalContacts.find((c) => c.id === primaryId)!;
  const secondaries = finalContacts.filter((c) => c.id !== primaryId);

  const emails: string[] = [];
  const phoneNumbers: string[] = [];
  if (primary.email) emails.push(primary.email);
  if (primary.phoneNumber) phoneNumbers.push(primary.phoneNumber);
  for (const c of secondaries) {
    if (c.email && !emails.includes(c.email)) emails.push(c.email);
    if (c.phoneNumber && !phoneNumbers.includes(c.phoneNumber)) phoneNumbers.push(c.phoneNumber);
  }

  return res.json({
    contact: {
      primaryContatctId: primaryId,
      emails,
      phoneNumbers,
      secondaryContactIds: secondaries.map((c) => c.id),
    },
  });
});

initDb().then(() => {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
});

export default app;