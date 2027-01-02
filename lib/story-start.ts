// Mark only new submissions. A restored turn, sample or edit never qualifies.
// Weak references keep no copy of anyone's words. No identity is persisted.
type TurnLike={role:string;text:string};
type DraftLike={sample?:boolean;turns:readonly TurnLike[]};
const pending=new WeakSet<TurnLike>();
function original(turn:TurnLike){return turn.role==='user'&&!!turn.text.trim();}

// A story's start is saved once a stored copy holds an original turn. A save
// is the first to carry one when the story has it and the server copy is not
// known to. Samples never count.
export function hasOriginal(story:DraftLike){return !story.sample&&story.turns.some(original);}
export function firstOriginalSave(story:DraftLike,serverHasOriginal:boolean){return !serverHasOriginal&&hasOriginal(story);}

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
