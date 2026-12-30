'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {worktree,checkpoint}=require('../core/store.cjs');
test('orphan configured CLI task never reaches legacy worktree/checkpoint',async()=>{
 const marker={engine:'codex',model:'gpt-fixture',effort:'high'},task={groupCliConfig:marker};
 const store=new Proxy({},{get(){throw Error('must not access storage or Git')}});
 await assert.rejects(worktree(store,task),/Permiso de worktree/);
 await assert.rejects(checkpoint(store,task),/Checkpoint de equipo/);
 const main=fs.readFileSync(path.resolve(__dirname,'..','main.cjs'),'utf8');
 assert.match(main,/linkedGroupTask=.{0,220}Object\.hasOwn\(t,"groupCliConfig"\)/);
 assert.match(main,/if\(Object\.hasOwn\(t,"groupSkillRef"\)\|\|Object\.hasOwn\(t,"groupCliConfig"\)\)throw Error/);
});
