import pg from "pg";
const c = new pg.Client({host:"db.kctelquqpkuzaduinqgy.supabase.co",port:5432,user:"postgres",password:process.env.SUPABASE_DB_PASSWORD,database:"postgres",ssl:{rejectUnauthorized:false}});
await c.connect();
for (const q of process.argv.slice(2)) { const r = await c.query(q); console.log(JSON.stringify(r.rows)); }
await c.end();
