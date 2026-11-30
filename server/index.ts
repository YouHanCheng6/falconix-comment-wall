import express from 'express';
import cors from 'cors';
import { createServer } from 'node:http';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Server } from 'socket.io';

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: true, credentials: true } });
const PORT = Number(process.env.PORT || 3001);
const webDir = join(process.cwd(), 'dist');

mkdirSync(join(process.cwd(), 'data'), { recursive: true });
const db = new DatabaseSync(join(process.cwd(), 'data', 'comment-wall.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, avatar TEXT NOT NULL, color TEXT NOT NULL, password_hash TEXT);
  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, content TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL,
    color TEXT NOT NULL, rotation REAL NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS likes (
    comment_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY(comment_id, user_id), FOREIGN KEY(comment_id) REFERENCES comments(id), FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS replies (
    id TEXT PRIMARY KEY, comment_id TEXT NOT NULL, user_id TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL, parent_id TEXT,
    FOREIGN KEY(comment_id) REFERENCES comments(id), FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);
try { db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT'); } catch { /* Existing databases already have this column. */ }
try { db.exec('ALTER TABLE replies ADD COLUMN parent_id TEXT'); } catch { /* Existing databases already have this column. */ }

const seedUsers = [
  ['chenxi', '陈曦', '陈', '#1d2939'], ['linna', '林娜', '林', '#e4a97d'], ['wangzi', '王梓', '王', '#69a9a3'],
  ['liujia', '刘佳', '刘', '#f2cf53'], ['zhaolei', '赵磊', '赵', '#765a4f'], ['sunke', '孙可', '孙', '#6b8fb3']
];
const insertUser = db.prepare('INSERT OR IGNORE INTO users (id,name,avatar,color) VALUES (?,?,?,?)');
for (const u of seedUsers) insertUser.run(...u);

type User = { id: string; name: string; avatar: string; color: string };
const sessions = new Map<string, string>();
const socketsByUser = new Map<string, Set<string>>();
const palette = ['#e5d8ff', '#dff8df', '#ffd9dd', '#ffe4bd', '#d8ecff', '#fff2c8'];

function hashPassword(password:string) { const salt=randomBytes(16).toString('hex'); return `${salt}:${scryptSync(password,salt,32).toString('hex')}`; }
function validPassword(password:string,stored:string) { const [salt,key]=stored.split(':'); if(!salt||!key)return false; const actual=scryptSync(password,salt,32), expected=Buffer.from(key,'hex'); return actual.length===expected.length&&timingSafeEqual(actual,expected); }
db.prepare('UPDATE users SET password_hash=? WHERE password_hash IS NULL').run(hashPassword('123456'));
function users(): User[] { return db.prepare('SELECT id,name,avatar,color FROM users ORDER BY rowid').all() as unknown as User[]; }
function getUser(id: string) { return db.prepare('SELECT id,name,avatar,color FROM users WHERE id=?').get(id) as unknown as User | undefined; }
function comments() {
  const rows = db.prepare(`SELECT c.*, u.name user_name, u.avatar, u.color user_color,
    (SELECT COUNT(*) FROM likes l WHERE l.comment_id=c.id) likes
    FROM comments c JOIN users u ON u.id=c.user_id ORDER BY c.created_at`).all() as Record<string, unknown>[];
  const likedBy = db.prepare(`SELECT u.id,u.name,u.avatar,u.color FROM likes l JOIN users u ON u.id=l.user_id WHERE l.comment_id=? ORDER BY l.created_at`);
  const replies = db.prepare(`SELECT r.id,r.comment_id,r.user_id,r.content,r.created_at,r.parent_id,u.name user_name,u.avatar,u.color user_color,pu.name reply_to_name FROM replies r JOIN users u ON u.id=r.user_id LEFT JOIN replies pr ON pr.id=r.parent_id LEFT JOIN users pu ON pu.id=pr.user_id WHERE r.comment_id=? ORDER BY r.created_at`);
  return rows.map(row => ({...row, liked_by: likedBy.all(String(row.id)), replies: replies.all(String(row.id))}));
}
function sessionUser(token?: string) { const id = token && sessions.get(token); return id ? getUser(id) : undefined; }
function onlineIds() { return [...socketsByUser.entries()].filter(([, set]) => set.size).map(([id]) => id); }
function emitPresence() { io.emit('presence', onlineIds()); }

app.use(cors());
app.use(express.json());
app.get('/api/users', (_req, res) => res.json(users()));
app.post('/api/login', (req, res) => {
  let user:User|undefined;
  if(req.body?.userId) user=getUser(String(req.body.userId));
  else {
    const name=String(req.body?.name||'').trim(), password=String(req.body?.password||'');
    const row=db.prepare('SELECT id,name,avatar,color,password_hash FROM users WHERE name=?').get(name) as (User&{password_hash:string})|undefined;
    if(!row||!validPassword(password,row.password_hash)) return res.status(401).json({message:'用户名或密码错误'});
    const {password_hash:_,...safeUser}=row; user=safeUser;
  }
  if (!user) return res.status(400).json({ message: '请选择一个用户' });
  const token = randomUUID(); sessions.set(token, user.id); res.json({ token, user });
});
app.post('/api/register', (req,res) => {
  const name=String(req.body?.name||'').trim(), password=String(req.body?.password||'');
  if(name.length<2||name.length>20) return res.status(400).json({message:'名字请输入 2-20 个字符'});
  if(password.length<4||password.length>32) return res.status(400).json({message:'密码请输入 4-32 个字符'});
  if(db.prepare('SELECT 1 FROM users WHERE name=?').get(name)) return res.status(409).json({message:'这个名字已经注册'});
  const id=randomUUID(), avatar=[...name][0], colors=['#1d2939','#e4a97d','#69a9a3','#f2cf53','#765a4f','#6b8fb3','#8b6fb8'];
  const color=colors[Math.floor(Math.random()*colors.length)];
  db.prepare('INSERT INTO users (id,name,avatar,color,password_hash) VALUES (?,?,?,?,?)').run(id,name,avatar,color,hashPassword(password));
  const user={id,name,avatar,color}; const token=randomUUID(); sessions.set(token,id); io.emit('users:updated',users()); res.status(201).json({token,user});
});
app.use(express.static(webDir));
app.use((_req, res) => res.sendFile(join(webDir, 'index.html')));

io.use((socket, next) => {
  const user = sessionUser(String(socket.handshake.auth?.token || ''));
  if (!user) return next(new Error('身份已失效，请重新进入'));
  socket.data.user = user; next();
});

io.on('connection', socket => {
  const user = socket.data.user as User;
  const set = socketsByUser.get(user.id) || new Set<string>(); set.add(socket.id); socketsByUser.set(user.id, set);
  socket.emit('snapshot', { comments: comments(), onlineIds: onlineIds() }); emitPresence();

  socket.on('comment:create', (data, done) => {
    const content = String(data?.content || '').trim().slice(0, 280);
    const x = Math.max(0, Math.min(92, Number(data?.x) || 0));
    const y = Math.max(0, Math.min(84, Number(data?.y) || 0));
    if (!content) return done?.({ ok: false, message: '评论不能为空' });
    const id = randomUUID(), now = new Date().toISOString();
    db.prepare('INSERT INTO comments VALUES (?,?,?,?,?,?,?,?,?)').run(id, user.id, content, x, y, palette[Math.floor(Math.random()*palette.length)], Math.round((Math.random()*6-3)*10)/10, now, now);
    const comment = {...db.prepare(`SELECT c.*, u.name user_name, u.avatar, u.color user_color, 0 likes FROM comments c JOIN users u ON u.id=c.user_id WHERE c.id=?`).get(id), liked_by:[], replies:[]};
    io.emit('comment:created', comment); done?.({ ok: true });
  });

  socket.on('comment:update', (data, done) => {
    const content = String(data?.content || '').trim().slice(0, 280);
    const row = db.prepare('SELECT user_id FROM comments WHERE id=?').get(String(data?.id)) as {user_id:string}|undefined;
    if (!row || row.user_id !== user.id) return done?.({ ok:false, message:'只能编辑自己的评论' });
    if (!content) return done?.({ ok:false, message:'评论不能为空' });
    const updatedAt = new Date().toISOString(); db.prepare('UPDATE comments SET content=?,updated_at=? WHERE id=?').run(content, updatedAt, data.id);
    io.emit('comment:updated', { id:data.id, content, updated_at:updatedAt }); done?.({ok:true});
  });

  socket.on('comment:move', (data, done) => {
    const row = db.prepare('SELECT user_id FROM comments WHERE id=?').get(String(data?.id)) as {user_id:string}|undefined;
    if (!row || row.user_id !== user.id) return done?.({ok:false, message:'只能移动自己的评论'});
    const x=Math.max(0,Math.min(92,Number(data.x)||0)), y=Math.max(0,Math.min(84,Number(data.y)||0));
    db.prepare('UPDATE comments SET x=?,y=?,updated_at=? WHERE id=?').run(x,y,new Date().toISOString(),data.id);
    socket.broadcast.emit('comment:moved',{id:data.id,x,y}); done?.({ok:true});
  });

  socket.on('comment:previewMove', data => {
    const row = db.prepare('SELECT user_id FROM comments WHERE id=?').get(String(data?.id)) as {user_id:string}|undefined;
    if (!row || row.user_id !== user.id) return;
    const x=Math.max(0,Math.min(92,Number(data.x)||0)), y=Math.max(0,Math.min(84,Number(data.y)||0));
    socket.broadcast.emit('comment:moved',{id:data.id,x,y});
  });

  socket.on('comment:toggleLike', (data, done) => {
    const id=String(data?.id||''); const row=db.prepare('SELECT user_id FROM comments WHERE id=?').get(id) as {user_id:string}|undefined;
    if (!row) return done?.({ok:false,message:'评论不存在'});
    const existing=db.prepare('SELECT 1 FROM likes WHERE comment_id=? AND user_id=?').get(id,user.id);
    if(existing) db.prepare('DELETE FROM likes WHERE comment_id=? AND user_id=?').run(id,user.id);
    else db.prepare('INSERT INTO likes VALUES (?,?,?)').run(id,user.id,new Date().toISOString());
    const count=(db.prepare('SELECT COUNT(*) count FROM likes WHERE comment_id=?').get(id) as {count:number}).count;
    const likedBy=db.prepare(`SELECT u.id,u.name,u.avatar,u.color FROM likes l JOIN users u ON u.id=l.user_id WHERE l.comment_id=? ORDER BY l.created_at`).all(id);
    io.emit('comment:likes',{id,likes:count,liked_by:likedBy}); done?.({ok:true,liked:!existing});
  });

  socket.on('reply:create', (data, done) => {
    const commentId=String(data?.commentId||''), content=String(data?.content||'').trim().slice(0,200);
    if(!db.prepare('SELECT 1 FROM comments WHERE id=?').get(commentId)) return done?.({ok:false,message:'评论不存在'});
    if(!content) return done?.({ok:false,message:'回复不能为空'});
    const parentId=data?.parentReplyId?String(data.parentReplyId):null;
    const parent=parentId?db.prepare(`SELECT r.id,u.name reply_to_name FROM replies r JOIN users u ON u.id=r.user_id WHERE r.id=? AND r.comment_id=?`).get(parentId,commentId) as {id:string;reply_to_name:string}|undefined:undefined;
    if(parentId&&!parent) return done?.({ok:false,message:'要回复的内容不存在'});
    const id=randomUUID(), createdAt=new Date().toISOString();
    db.prepare('INSERT INTO replies (id,comment_id,user_id,content,created_at,parent_id) VALUES (?,?,?,?,?,?)').run(id,commentId,user.id,content,createdAt,parentId);
    const reply={id,comment_id:commentId,user_id:user.id,content,created_at:createdAt,parent_id:parentId,reply_to_name:parent?.reply_to_name||null,user_name:user.name,avatar:user.avatar,user_color:user.color};
    io.emit('reply:created',{commentId,reply}); done?.({ok:true});
  });

  socket.on('comment:delete', (data, done) => {
    const id=String(data?.id||'');
    const row=db.prepare('SELECT user_id FROM comments WHERE id=?').get(id) as {user_id:string}|undefined;
    if (!row || row.user_id!==user.id) return done?.({ok:false,message:'只能删除自己的评论'});
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM likes WHERE comment_id=?').run(id);
      db.prepare('DELETE FROM replies WHERE comment_id=?').run(id);
      db.prepare('DELETE FROM comments WHERE id=?').run(id);
      db.exec('COMMIT');
      io.emit('comment:deleted',{id}); done?.({ok:true});
    } catch {
      db.exec('ROLLBACK'); done?.({ok:false,message:'删除失败，请重试'});
    }
  });

  socket.on('account:delete', (_data, done) => {
    db.exec('BEGIN');
    try {
      const ownComments=db.prepare('SELECT id FROM comments WHERE user_id=?').all(user.id) as {id:string}[];
      const deleteLikes=db.prepare('DELETE FROM likes WHERE comment_id=?'), deleteReplies=db.prepare('DELETE FROM replies WHERE comment_id=?');
      for(const comment of ownComments){deleteLikes.run(comment.id);deleteReplies.run(comment.id);}
      db.prepare('DELETE FROM likes WHERE user_id=?').run(user.id);
      db.prepare('DELETE FROM replies WHERE user_id=?').run(user.id);
      db.prepare('DELETE FROM comments WHERE user_id=?').run(user.id);
      db.prepare('DELETE FROM users WHERE id=?').run(user.id);
      db.exec('COMMIT');
      for(const [token,userId] of sessions) if(userId===user.id) sessions.delete(token);
      done?.({ok:true});
      io.emit('users:updated',users()); io.emit('comments:reset',comments());
      setTimeout(()=>socket.disconnect(true),50);
    } catch {
      db.exec('ROLLBACK'); done?.({ok:false,message:'账号注销失败，请重试'});
    }
  });

  socket.on('disconnect', () => { const s=socketsByUser.get(user.id); s?.delete(socket.id); if (!s?.size) socketsByUser.delete(user.id); emitPresence(); });
});

httpServer.listen(PORT, () => console.log(`Comment wall running at http://localhost:${PORT}`));
