// Node 24, no network. Run from the storypress root with node --test scripts/story-start.test.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {markInput,initialAttempt,takeStart,hasOriginal,firstOriginalSave} from '../lib/story-start.ts'

const turn=(text='fixture',role='user')=>({text,role})
const draft=(...turns)=>({sample:false,turns})
const tick=()=>new Promise(resolve=>setImmediate(resolve))
// Analytics is opt-in: the fake browser holds an earlier "allow" unless a test asks otherwise.
async function sdk(tag,storage=true,consent='granted:2026-12-01'){
 const calls=[],data=new Map()
 globalThis.window={growth:{track:(...args)=>calls.push(args)}}
 globalThis.document={}
 globalThis.localStorage={getItem:()=>consent,setItem:(_,value)=>{consent=value}}
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,get(){
  if(!storage)throw Error('storage unavailable')
  return {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}
 }})
 const g=await import('../lib/growth.ts?'+tag)
 return {g,calls,data,commit(story){if(takeStart(story))g.trackGrowth('story_started')}}
}
test('signup by itself does not emit a start',async()=>{
 const {g,calls}=await sdk('signup')
 g.trackGrowth('signup')
 g.configureGrowth('https://example.invalid/sdk.js')
 await tick()
 assert.deepEqual(calls,[['signup','signup']])
})
test('guest gate, sign-in, accepted reply and retry transmit names only',async()=>{
 const {g,calls,data,commit}=await sdk('guest')
 const story=draft(turn('question','assistant'))
 assert.equal(initialAttempt(story,'  '),false)
 assert.equal(initialAttempt(story,'private fixture'),true)
 g.trackGrowth('story_signin_required')
 g.trackGrowth('story_signin_required')
 g.trackGrowth('signup')
 commit(story)
 story.turns.push(markInput(turn('private fixture')))
 commit(story)
 commit(story)
 commit(structuredClone(story))
 assert.equal(initialAttempt(story,'next'),false)
 story.turns.push(markInput(turn('next')))
 commit(story)
 g.trackGrowth('story_completed')
 g.trackGrowth('story_completed')
 g.configureGrowth('https://example.invalid/sdk.js')
 await tick()
 assert.deepEqual(calls,['story_signin_required','signup','story_started','story_completed'].map(x=>[x,x]))
 assert.ok(!JSON.stringify([...data]).includes('private fixture'))
})
test('sample, empty, assistant and restored turns stay out',()=>{
 const sample={sample:true,turns:[markInput(turn())]}
 assert.equal(initialAttempt(sample,'hi'),false)
 assert.equal(takeStart(sample),false)
 sample.sample=false
 assert.equal(takeStart(sample),false)
 assert.equal(takeStart(draft(markInput(turn('  ')),markInput(turn('q','assistant')))),false)
 assert.equal(takeStart(draft(turn('restored'),markInput(turn('second')))),false)
})
test('only committed live speech counts, including batched replies',()=>{
 markInput(turn('rejected at limit'))
 assert.equal(takeStart(draft()),false)
 const story=draft(markInput(turn('q','assistant')),markInput(turn('voice')),markInput(turn('next')))
 assert.equal(takeStart(story),true)
 assert.equal(takeStart(story),false)
})
test('two new drafts in a tab are distinct, even with identical words',async()=>{
 const {g,calls,commit}=await sdk('twice')
 g.configureGrowth('https://example.invalid/sdk.js')
 for(let i=0;i<2;i++)commit(draft(markInput(turn())))
 await tick()
 assert.deepEqual(calls,[['story_started','story_started'],['story_started','story_started']])
})
test('unset configuration drops early and later starts',async()=>{
 const {g,calls,data,commit}=await sdk('disabled')
 commit(draft(markInput(turn())))
 g.configureGrowth(undefined)
 commit(draft(markInput(turn())))
 await tick()
 assert.equal(calls.length+data.size,0)
})
test('a start waits for the analytics answer: sent on allow, dropped on no thanks',async()=>{
 for(const [choice,expected] of [['granted',[['story_started','story_started']]],['denied',[]]]){
  const {g,calls,data,commit}=await sdk('consent-'+choice,true,null)
  g.configureGrowth('https://example.invalid/sdk.js')
  commit(draft(markInput(turn())))
  await tick()
  assert.equal(calls.length+data.size,0)
  g.setGrowthConsent(choice)
  commit(draft(markInput(turn('later'))))
  await tick()
  assert.deepEqual(calls,choice==='granted'?[...expected,...expected]:expected)
 }
})
test('storage denial does not duplicate retries within the page',async()=>{
 const {g,calls,commit}=await sdk('blocked',false)
 g.configureGrowth('https://example.invalid/sdk.js')
 const story=draft(markInput(turn()))
 for(let i=0;i<2;i++){commit(story);g.trackGrowth('story_completed')}
 await tick()
 assert.deepEqual(calls,[['story_started','story_started'],['story_completed','story_completed']])
})
test('a save is the first with an original turn only when the server copy has none',()=>{
 const typing=draft(turn('question','assistant')),told=draft(turn('question','assistant'),turn('fixture'))
 assert.equal(hasOriginal(typing),false)
 assert.equal(hasOriginal(draft(turn('  '))),false)
 assert.equal(hasOriginal(told),true)
 assert.equal(hasOriginal({...told,sample:true}),false)
 assert.equal(firstOriginalSave(typing,false),false)
 assert.equal(firstOriginalSave(told,false),true)
 assert.equal(firstOriginalSave(told,true),false)
 assert.equal(firstOriginalSave({...told,sample:true},false),false)
 assert.equal(takeStart(told),false,'being saved is separate from being accepted: a restored turn is never a local start')
})
test('source wiring covers send, direct generation, sign-in gate and live voice',()=>{
 const src=readFileSync(new URL('../app/storypress.tsx',import.meta.url),'utf8')
 for(const marker of ['markInput({ role: "user" as const, text: value.trim()', "markInput({role:'user' as const,text:input.trim()", 'markInput(turn);setStory','if(takeStart(', 'initialAttempt(latest.current.story,value)','initialAttempt(story,input)','if(firstAttempt)trackGrowth("story_signin_required")'])assert.ok(src.includes(marker),marker)
 assert.equal(src.match(/trackGrowth\('story_started'\)/g)?.length,1)
})
