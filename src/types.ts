export type User = { id:string; name:string; avatar:string; color:string };
export type Reply = { id:string; comment_id:string; user_id:string; content:string; created_at:string; parent_id:string|null; reply_to_name:string|null; user_name:string; avatar:string; user_color:string };
export type Comment = {
  id:string; user_id:string; content:string; x:number; y:number; color:string; rotation:number;
  created_at:string; updated_at:string; user_name:string; avatar:string; user_color:string; likes:number;
  liked_by: User[];
  replies: Reply[];
};
export type Tool = 'select'|'create'|'move';
