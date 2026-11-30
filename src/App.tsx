import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Heart, LockKeyhole, MessageCircle, MousePointer2, Move, Plus, Sparkles, Trash2, UserPlus, UserRound, Users, UserX, X } from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import type { Comment, Reply, Tool, User } from './types';

const api = async <T,>(path:string, options?:RequestInit):Promise<T> => {
  const response=await fetch(path,{...options,headers:{'Content-Type':'application/json',...(options?.headers||{})}});
  const data=await response.json(); if(!response.ok) throw new Error(data.message||'请求失败'); return data;
};

function Login({onLogin}:{onLogin:(token:string,user:User)=>void}) {
  const [users,setUsers]=useState<User[]>([]), [selected,setSelected]=useState(''), [error,setError]=useState('');
  const [mode,setMode]=useState<'quick'|'password'|'register'>('quick'), [name,setName]=useState(''), [password,setPassword]=useState(''), [busy,setBusy]=useState(false);
  useEffect(()=>{ api<User[]>('/api/users').then(u=>{setUsers(u);setSelected(u[0]?.id||'');}).catch(e=>setError(e.message)); },[]);
  const submit=async(e?:React.FormEvent)=>{e?.preventDefault();if(busy)return;setBusy(true);setError('');try{const path=mode==='register'?'/api/register':'/api/login';const body=mode==='quick'?{userId:selected}:{name,password};const r=await api<{token:string,user:User}>(path,{method:'POST',body:JSON.stringify(body)});onLogin(r.token,r.user)}catch(err){setError((err as Error).message)}finally{setBusy(false)}};
  const switchMode=(next:typeof mode)=>{setMode(next);setError('');setName('');setPassword('')};
  return <main className="login-page">
    <div className="login-ambient" aria-hidden="true"><span className="ambient-note note-a"><i/>想法，从这里发生</span><span className="ambient-note note-b"><i/>实时分享</span><span className="ambient-note note-c"><i/>让每条建议被看见</span><b className="ambient-dot dot-a"/><b className="ambient-dot dot-b"/></div>
    <section className="login-card">
      <header className="login-head"><div className="brand-mark"><Sparkles size={21}/></div><div><p className="eyebrow">鹰眼智能 · 实时评论墙</p><h1>欢迎回来</h1></div></header>
      <p className="login-copy">选择已有账号快捷进入，或使用账号密码登录。</p>
      <nav className="login-tabs">
        <button className={mode==='quick'?'active':''} onClick={()=>switchMode('quick')}><Users size={14}/>选择账号</button>
        <button className={mode==='password'?'active':''} onClick={()=>switchMode('password')}><LockKeyhole size={14}/>密码登录</button>
        <button className={mode==='register'?'active':''} onClick={()=>switchMode('register')}><UserPlus size={14}/>注册</button>
      </nav>
      {mode==='quick'?<div className="quick-login"><div className="identity-grid">
        {users.map(u=><button key={u.id} className={`identity ${selected===u.id?'selected':''}`} onClick={()=>setSelected(u.id)}><Avatar user={u}/><span>{u.name}</span></button>)}
      </div><button className="enter-button" onClick={()=>submit()} disabled={!selected||busy}>{busy?'正在进入…':'进入评论墙'} <span>→</span></button></div>
      :<form className="account-form" onSubmit={submit}>
        <label><span>名字</span><input autoFocus value={name} maxLength={20} onChange={e=>setName(e.target.value)} placeholder={mode==='register'?'输入你的名字':'输入注册名字'}/></label>
        <label><span>密码</span><input type="password" value={password} maxLength={32} onChange={e=>setPassword(e.target.value)} placeholder={mode==='register'?'设置 4-32 位密码':'输入密码'}/></label>
        {mode==='password'&&<small className="default-password">预置账号的初始密码为 123456</small>}
        <button className="enter-button" type="submit" disabled={!name.trim()||!password||busy}>{busy?(mode==='register'?'正在创建…':'正在登录…'):(mode==='register'?'创建账号并进入':'登录')} <span>→</span></button>
      </form>}
      {error&&<p className="error">{error}</p>}
      <footer className="login-foot"><span><i/>服务连接正常</span><em>所有建议实时同步</em></footer>
    </section>
  </main>;
}

function Avatar({user,online=false}:{user:Pick<User,'name'|'avatar'|'color'>,online?:boolean}) {
  return <span className="avatar" style={{background:user.color}}>{user.avatar}<i className={online?'online':''}/></span>;
}

export default function App(){
  const [auth,setAuth]=useState<{token:string,user:User}|null>(()=>{try{return JSON.parse(sessionStorage.getItem('wall-auth')||'null')}catch{return null}});
  if(!auth) return <Login onLogin={(token,user)=>{const a={token,user};sessionStorage.setItem('wall-auth',JSON.stringify(a));setAuth(a)}}/>;
  return <Wall auth={auth} onLogout={()=>{sessionStorage.removeItem('wall-auth');setAuth(null)}}/>;
}

function Wall({auth,onLogout}:{auth:{token:string,user:User};onLogout:()=>void}){
  const [users,setUsers]=useState<User[]>([]), [comments,setComments]=useState<Comment[]>([]), [online,setOnline]=useState<string[]>([]);
  const [tool,setTool]=useState<Tool>('select'), [socket,setSocket]=useState<Socket|null>(null), [toast,setToast]=useState('');
  const [composer,setComposer]=useState<{x:number;y:number}|null>(null), [draft,setDraft]=useState(''), [editing,setEditing]=useState<Comment|null>(null);
  const [connected,setConnected]=useState(false), [submitting,setSubmitting]=useState(false);
  const [pendingDelete,setPendingDelete]=useState<Comment|null>(null), [deleting,setDeleting]=useState(false);
  const [replying,setReplying]=useState<{comment:Comment;reply?:Reply}|null>(null), [replyDraft,setReplyDraft]=useState('');
  const [accountMenu,setAccountMenu]=useState(false), [profileOpen,setProfileOpen]=useState(false), [accountDelete,setAccountDelete]=useState(false), [deletingAccount,setDeletingAccount]=useState(false);
  const boardRef=useRef<HTMLDivElement>(null);
  const composerDrag=useRef<{dx:number;dy:number}|null>(null);
  useEffect(()=>{ api<User[]>('/api/users').then(setUsers); const s=io({auth:{token:auth.token}}); setSocket(s);
    s.on('connect',()=>setConnected(true)); s.on('disconnect',()=>setConnected(false));
    s.on('connect_error',e=>{setConnected(false);setToast(e.message); if(e.message.includes('失效')) setTimeout(onLogout,1000)});
    s.on('snapshot',d=>{setComments(d.comments);setOnline(d.onlineIds)}); s.on('presence',setOnline);
    s.on('comment:created',(c:Comment)=>setComments(v=>[...v,c]));
    s.on('comment:updated',(d:Partial<Comment>&{id:string})=>setComments(v=>v.map(c=>c.id===d.id?{...c,...d}:c)));
    s.on('comment:moved',(d:{id:string;x:number;y:number})=>setComments(v=>v.map(c=>c.id===d.id?{...c,...d}:c)));
    s.on('comment:likes',(d:{id:string;likes:number;liked_by:User[]})=>setComments(v=>v.map(c=>c.id===d.id?{...c,...d}:c)));
    s.on('comment:deleted',(d:{id:string})=>setComments(v=>v.filter(c=>c.id!==d.id)));
    s.on('users:updated',(next:User[])=>setUsers(next));
    s.on('comments:reset',(next:Comment[])=>setComments(next));
    s.on('reply:created',(d:{commentId:string;reply:Reply})=>setComments(v=>v.map(c=>c.id===d.commentId?{...c,replies:[...(c.replies||[]),d.reply]}:c)));
    return()=>{s.disconnect()};
  },[auth.token]);
  useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(''),2400);return()=>clearTimeout(t)},[toast]);

  const boardClick=(e:React.MouseEvent)=>{ if(composer||tool!=='create'||!boardRef.current||(e.target as HTMLElement).closest('.note'))return; const r=boardRef.current.getBoundingClientRect(); setComposer({x:(e.clientX-r.left)/r.width*100,y:(e.clientY-r.top)/r.height*100});setDraft(''); };
  const composerPointerDown=(e:React.PointerEvent<HTMLDivElement>)=>{if(!boardRef.current||(e.target as HTMLElement).closest('button'))return;const box=e.currentTarget.parentElement!.getBoundingClientRect();composerDrag.current={dx:e.clientX-box.left,dy:e.clientY-box.top};e.currentTarget.setPointerCapture(e.pointerId);e.preventDefault()};
  const composerPointerMove=(e:React.PointerEvent<HTMLDivElement>)=>{if(!composerDrag.current||!boardRef.current)return;const r=boardRef.current.getBoundingClientRect();const x=Math.max(0,Math.min(78,(e.clientX-r.left-composerDrag.current.dx)/r.width*100)),y=Math.max(4,Math.min(68,(e.clientY-r.top-composerDrag.current.dy)/r.height*100));setComposer({x,y})};
  const composerPointerUp=()=>{composerDrag.current=null};
  const create=()=>{if(!draft.trim()||!composer||submitting)return;setSubmitting(true);socket?.emit('comment:create',{content:draft,x:composer.x,y:composer.y},(r:any)=>{setSubmitting(false);if(r.ok){setComposer(null);setDraft('');setTool('select');setToast('评论已贴到墙上')}else setToast(r.message)})};
  const saveEdit=()=>{if(!editing||!editing.content.trim()||submitting)return;setSubmitting(true);socket?.emit('comment:update',{id:editing.id,content:editing.content},(r:any)=>{setSubmitting(false);if(r.ok){setEditing(null);setToast('修改已保存')}else setToast(r.message)})};
  const like=(id:string)=>socket?.emit('comment:toggleLike',{id},(r:any)=>{if(!r.ok)setToast(r.message)});
  const confirmDelete=()=>{if(!pendingDelete||deleting)return;setDeleting(true);socket?.emit('comment:delete',{id:pendingDelete.id},(r:any)=>{setDeleting(false);if(r.ok){setPendingDelete(null);setToast('评论已删除')}else setToast(r.message)})};
  const openReply=(comment:Comment,reply?:Reply)=>{setReplying({comment,reply});setReplyDraft('')};
  const submitReply=()=>{if(!replying||!replyDraft.trim()||submitting)return;setSubmitting(true);socket?.emit('reply:create',{commentId:replying.comment.id,parentReplyId:replying.reply?.id,content:replyDraft},(r:any)=>{setSubmitting(false);if(r.ok){setReplying(null);setReplyDraft('');setToast('回复已发布')}else setToast(r.message)})};
  const deleteAccount=()=>{if(deletingAccount)return;setDeletingAccount(true);socket?.emit('account:delete',{},(r:any)=>{setDeletingAccount(false);if(r.ok)onLogout();else setToast(r.message)})};
  return <div className={`app tool-${tool}`}>
    <aside className="rail">
      <button className="rail-logo" title="退出" onClick={onLogout}><Sparkles size={18}/></button>
      <div className="people">{users.map(u=><div className="person" key={u.id}><Avatar user={u} online={online.includes(u.id)}/><span>{u.name}{u.id===auth.user.id?' · 我':''}</span></div>)}</div>
      <div className="me-wrap"><button className="me" title="账户" onClick={()=>setAccountMenu(v=>!v)}><Avatar user={auth.user} online/></button>{accountMenu&&<div className="account-menu"><header><Avatar user={auth.user} online/><span><b>{auth.user.name}</b><small>当前账号</small></span></header><button onClick={()=>{setAccountMenu(false);setProfileOpen(true)}}><UserRound size={15}/>个人中心</button><button className="account-danger" onClick={()=>{setAccountMenu(false);setAccountDelete(true)}}><UserX size={15}/>注销账号</button></div>}</div>
    </aside>
    <section className="board" ref={boardRef} onClick={boardClick}>
      <header className="board-meta"><span>共反馈 <b>{comments.length}</b> 条建议</span><small>{connected&&<i className="connection"><em/>实时连接</i>}{new Date().toLocaleDateString('zh-CN')}</small></header>
      {comments.map(c=><Note key={c.id} comment={c} mine={c.user_id===auth.user.id} currentUserId={auth.user.id} tool={tool} board={boardRef} onMove={(x,y)=>setComments(v=>v.map(n=>n.id===c.id?{...n,x,y}:n))} onMovePreview={(x,y)=>socket?.emit('comment:previewMove',{id:c.id,x,y})} onMoveCommit={(x,y)=>socket?.emit('comment:move',{id:c.id,x,y})} onLike={()=>like(c.id)} onReply={(reply)=>openReply(c,reply)} onEdit={()=>setEditing({...c})} onDelete={()=>setPendingDelete(c)}/>) }
      {!comments.length&&!composer&&<div className="empty"><span>墙上还很安静</span><p>点击画布任意位置，留下第一条建议</p></div>}
      {composer&&<div className="composer" style={{left:`${Math.min(composer.x,78)}%`,top:`${Math.min(composer.y,68)}%`}} onClick={e=>e.stopPropagation()}>
        <div className="composer-handle" onPointerDown={composerPointerDown} onPointerMove={composerPointerMove} onPointerUp={composerPointerUp} onPointerCancel={composerPointerUp}><span><Move size={14}/>拖动到想要的位置</span><button className="close" onClick={()=>setComposer(null)}><X size={16}/></button></div><label>写下你的想法</label>
        <textarea autoFocus maxLength={280} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="具体的建议，会更容易被看见…"/>
        <div><span>{draft.length}/280</span><button onClick={create} disabled={!draft.trim()||submitting}>{submitting?'正在发布…':'贴到墙上'}</button></div>
      </div>}
      <nav className={`toolbar ${composer?'locked':''}`} aria-label="画布工具" aria-disabled={!!composer} onClick={e=>e.stopPropagation()}>
        <ToolButton active={tool==='select'} label="选择" onClick={()=>setTool('select')}><MousePointer2 size={17}/></ToolButton>
        <ToolButton active={tool==='create'} label="新增评论" onClick={()=>{setTool('create');setDraft('');setComposer({x:42,y:34})}}><Plus size={18}/></ToolButton>
        <ToolButton active={tool==='move'} label="拖动卡片" onClick={()=>setTool('move')}><Move size={17}/></ToolButton>
      </nav>
      <div className="mode-tip"><MousePointer2 size={13}/>{tool==='select'?'选择模式：点赞、回复或管理评论':tool==='create'?'拖动新卡片选择位置并填写':'拖动自己的卡片调整位置'}</div>
    </section>
    {editing&&<div className="modal" onMouseDown={()=>!submitting&&setEditing(null)}><div className="edit-box" onMouseDown={e=>e.stopPropagation()}><h2>编辑评论</h2><p>修改后，所有在线用户将立即看到。</p><textarea autoFocus maxLength={280} value={editing.content} onChange={e=>setEditing({...editing,content:e.target.value})}/><div><button className="ghost" disabled={submitting} onClick={()=>setEditing(null)}>取消</button><button className="save" disabled={!editing.content.trim()||submitting} onClick={saveEdit}>{submitting?'正在保存…':'保存修改'}</button></div></div></div>}
    {replying&&<div className="reply-overlay" onMouseDown={()=>!submitting&&setReplying(null)}><div className="reply-popover" onMouseDown={e=>e.stopPropagation()}><header><span><MessageCircle size={16}/>回复 {replying.reply?.user_name||replying.comment.user_name}</span><button onClick={()=>setReplying(null)}><X size={16}/></button></header><blockquote>{replying.reply?.content||replying.comment.content}</blockquote><textarea autoFocus maxLength={200} value={replyDraft} onChange={e=>setReplyDraft(e.target.value)} placeholder={`回复 ${replying.reply?.user_name||replying.comment.user_name}…`}/><footer><small>{replyDraft.length}/200</small><button disabled={!replyDraft.trim()||submitting} onClick={submitReply}>{submitting?'正在发布…':'发布回复'}</button></footer></div></div>}
    {pendingDelete&&<div className="delete-overlay" onMouseDown={()=>!deleting&&setPendingDelete(null)}><div className="delete-popover" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" onMouseDown={e=>e.stopPropagation()}>
      <span className="delete-icon"><AlertTriangle size={19}/></span><div className="delete-copy"><h2 id="delete-title">删除这条评论？</h2><p>“{pendingDelete.content.length>44?pendingDelete.content.slice(0,44)+'…':pendingDelete.content}”</p><small>删除后将从所有人的评论墙中移除，且无法恢复。</small></div>
      <div className="delete-actions"><button className="ghost" disabled={deleting} onClick={()=>setPendingDelete(null)}>取消</button><button className="danger" disabled={deleting} onClick={confirmDelete}>{deleting?'正在删除…':'确认删除'}</button></div>
    </div></div>}
    {profileOpen&&<div className="profile-overlay" onMouseDown={()=>setProfileOpen(false)}><div className="profile-card" onMouseDown={e=>e.stopPropagation()}><button className="profile-close" onClick={()=>setProfileOpen(false)}><X size={16}/></button><Avatar user={auth.user} online/><p>个人中心</p><h2>{auth.user.name}</h2><div className="profile-stat"><b>{comments.filter(c=>c.user_id===auth.user.id).length}</b><span>发布的评论</span></div></div></div>}
    {accountDelete&&<div className="delete-overlay" onMouseDown={()=>!deletingAccount&&setAccountDelete(false)}><div className="delete-popover account-delete-popover" role="alertdialog" aria-modal="true" onMouseDown={e=>e.stopPropagation()}><span className="delete-icon"><UserX size={19}/></span><div className="delete-copy"><h2>确定注销账号？</h2><p>账号“{auth.user.name}”将被永久删除</p><small>你的评论、回复和点赞记录会一并删除，此操作无法恢复。</small></div><div className="delete-actions"><button className="ghost" disabled={deletingAccount} onClick={()=>setAccountDelete(false)}>取消</button><button className="danger" disabled={deletingAccount} onClick={deleteAccount}>{deletingAccount?'正在注销…':'确认注销'}</button></div></div></div>}
    {toast&&<div className="toast">{toast}</div>}
  </div>;
}

function ToolButton({active,label,onClick,children}:{active:boolean;label:string;onClick:()=>void;children:React.ReactNode}){return <button className={active?'active':''} onClick={onClick} title={label}>{children}<span>{label}</span></button>}

function Note({comment,mine,currentUserId,tool,board,onMove,onMovePreview,onMoveCommit,onLike,onReply,onEdit,onDelete}:{comment:Comment;mine:boolean;currentUserId:string;tool:Tool;board:React.RefObject<HTMLDivElement|null>;onMove:(x:number,y:number)=>void;onMovePreview:(x:number,y:number)=>void;onMoveCommit:(x:number,y:number)=>void;onLike:()=>void;onReply:(reply?:Reply)=>void;onEdit:()=>void;onDelete:()=>void}){
  const drag=useRef<{dx:number;dy:number}|null>(null);
  const lastPosition=useRef({x:comment.x,y:comment.y}), lastPreview=useRef(0);
  const [repliesOpen,setRepliesOpen]=useState(false);
  const pointerDown=(e:React.PointerEvent)=>{if(tool!=='move'||!mine||!board.current)return;e.preventDefault();const rect=(e.currentTarget as HTMLElement).getBoundingClientRect();drag.current={dx:e.clientX-rect.left,dy:e.clientY-rect.top};(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)};
  const pointerMove=(e:React.PointerEvent)=>{if(!drag.current||!board.current)return;const r=board.current.getBoundingClientRect();const x=Math.max(0,Math.min(88,(e.clientX-r.left-drag.current.dx)/r.width*100)),y=Math.max(4,Math.min(82,(e.clientY-r.top-drag.current.dy)/r.height*100));lastPosition.current={x,y};onMove(x,y);const now=Date.now();if(now-lastPreview.current>=50){lastPreview.current=now;onMovePreview(x,y)}};
  const pointerUp=()=>{if(drag.current)onMoveCommit(lastPosition.current.x,lastPosition.current.y);drag.current=null};
  const click=()=>{};
  return <article className={`note ${mine?'mine':''}`} style={{left:`${comment.x}%`,top:`${comment.y}%`,background:comment.color,transform:`rotate(${comment.rotation}deg)`}} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onClick={click}>
    <span className="tape"/><p>{comment.content}</p><footer><span className="author"><Avatar user={{name:comment.user_name,avatar:comment.avatar,color:comment.user_color}}/><i><b>{comment.user_name}</b><small>{new Date(comment.created_at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})}</small></i></span><span className="card-actions"><button className="reply-action" disabled={tool!=='select'} onClick={e=>{e.stopPropagation();if(tool==='select')onReply()}} title={tool==='select'?'回复这条评论':'切换到选择工具后操作'}><MessageCircle size={13}/>回复</button><span className="like-wrap">{comment.liked_by?.length>0&&<span className="likers">{comment.liked_by.map(u=><span key={u.id}><Avatar user={u}/>{u.name}{u.id===currentUserId?'（我）':''}</span>)}</span>}<button className={`heart ${comment.liked_by?.some(u=>u.id===currentUserId)?'liked':''}`} disabled={tool!=='select'} onClick={e=>{e.stopPropagation();if(tool==='select')onLike()}} title={tool==='select'?(comment.liked_by?.some(u=>u.id===currentUserId)?'取消点赞':'点赞'):'切换到选择工具后操作'}><Heart size={14} fill="currentColor"/>{comment.likes||''}</button></span></span></footer>
    {comment.replies?.length>0&&<div className="reply-thread"><button className="reply-toggle" onClick={e=>{e.stopPropagation();setRepliesOpen(v=>!v)}}>{repliesOpen?<ChevronUp size={13}/>:<ChevronDown size={13}/>} {repliesOpen?'收起':'下拉查看'} {comment.replies.length} 条回复</button>{repliesOpen&&<div className="reply-list">{comment.replies.map(r=><div className="reply-item" key={r.id}><Avatar user={{name:r.user_name,avatar:r.avatar,color:r.user_color}}/><div><b>{r.user_name}{r.reply_to_name&&<span> 回复 @{r.reply_to_name}</span>}</b><p>{r.content}</p><span className="reply-meta"><small>{new Date(r.created_at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})}</small><button disabled={tool!=='select'} title={tool==='select'?'回复':'切换到选择工具后操作'} onClick={e=>{e.stopPropagation();if(tool==='select')onReply(r)}}><MessageCircle size={10}/>回复</button></span></div></div>)}</div>}</div>}
    {mine&&tool==='select'&&<span className="note-actions"><button onClick={e=>{e.stopPropagation();onEdit()}}>编辑</button><button className="delete-note" title="删除" onClick={e=>{e.stopPropagation();onDelete()}}><Trash2 size={11}/></button></span>}
  </article>;
}
