// Mark only new submissions. A restored turn, sample or edit never qualifies.
// Weak references keep no copy of anyone's words. No identity is persisted.
type TurnLike={role:string;text:string};
type DraftLike={sample?:boolean;turns:readonly TurnLike[]};
const pending=new WeakSet<TurnLike>();
function original(turn:TurnLike){return turn.role==='user'&&!!turn.text.trim();}

export function initialAttempt(story:DraftLike,value:string){
 return !story.sample&&!!value.trim()&&!story.turns.some(original);
}

export function markInput<T extends TurnLike>(turn:T):T{
 if(original(turn))pending.add(turn);
 return turn;
}

// Call after commit, outside React's updater. Live turns rejected at the
// turn limit never enter the draft. Consume each mark exactly once.
export function takeStart(story:DraftLike):boolean{
 let first=true,started=false;
 for(const turn of story.turns){
  if(!original(turn))continue;
  if(pending.delete(turn)&&first&&!story.sample)started=true;
  first=false;
 }
 return started;
}
