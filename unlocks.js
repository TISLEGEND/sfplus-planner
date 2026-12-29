(function(root){'use strict';
const catalog=typeof module!=='undefined'?require('./data/unlock-catalog'):root.SFUnlockCatalog;
const short=v=>String(v||'').split('.').pop().replace(/['"]$/,'');
function extract(save){const schematics=new Set(),recipes=new Set();let sm=false,rm=false;for(const l of Object.values(save.levels||{}))for(const o of l.objects||[]){if(/SchematicManager/.test(o.typePath)){sm=true;for(const x of o.properties?.mPurchasedSchematics?.values||[])if(x.pathName)schematics.add(short(x.pathName));}if(/FGRecipeManager$/.test(o.typePath)){rm=true;for(const x of o.properties?.mAvailableRecipes?.values||[])if(x.pathName)recipes.add(short(x.pathName));}}if(!sm&&!rm)throw Error('세이브에서 해금 관리자를 찾지 못했습니다. JSON 가져오기 또는 수동 편집을 사용하세요.');return {version:1,source:save.header?.sessionName||'세이브',schematics:[...schematics].sort(),recipes:[...recipes].sort(),recipeOverrides:{},recipeManagerPresent:rm};}
function validate(v){if(!v||v.version!==1||!Array.isArray(v.schematics)||!Array.isArray(v.recipes)||v.schematics.length>20000||v.recipes.length>30000)throw Error('해금 JSON 형식 오류');const clean=a=>[...new Set(a.map(x=>{if(typeof x!=='string'||!x||x.length>1000)throw Error('해금 ID 형식 오류');return short(x);} ))];const overrides={};for(const [k,b]of Object.entries(v.recipeOverrides||{})){if(k.length>1000||typeof b!=='boolean')throw Error('수동 해금 값 오류');overrides[k]=b;}return {version:1,source:String(v.source||'JSON').slice(0,200),schematics:clean(v.schematics),recipes:clean(v.recipes),recipeOverrides:overrides,recipeManagerPresent:!!v.recipeManagerPresent};}
let state={enabled:false,profile:null,tiers:{}};let revision=0;const cache=new WeakMap();
function groups(r){
 if(r.unlockRequirements?.length)return r.unlockRequirements.map(id=>[id]);
 const m=r.modularMiner;
 if(!m)return [catalog.aliases[r.id]?.length?catalog.aliases[r.id]:[r.id]];
 const drills=[1,2,3].filter(t=>t>=m.minTier).map(t=>'Recipe_Module_Drill_T'+t+'_C');
 const required=[['Recipe_ModularMiner_C'],drills];
 if(m.stage!=='Drill')required.push(['Recipe_Module_'+m.stage+'_C']);
 for(const ref of m.properties?.mNeededModules||[]){
  if(ref.ObjectName?.includes('FluidModule'))required.push(['Recipe_Module_Fluid_C']);
  if(ref.ObjectName?.includes('PowerShard'))required.push(['Recipe_Module_Energy_C','Recipe_Module_Energy_Mk2_C']);
 }
 return required;
}
function unlocked(p,id){return Object.hasOwn(p.recipeOverrides,id)?p.recipeOverrides[id]:p.recipes.includes(id)||(!p.recipeManagerPresent&&(catalog.requirements[id]||[]).some(s=>p.schematics.includes(s)));}
function allowed(r){if(!r)return false;if(!state.enabled)return true;const p=state.profile;if(!p)return false;if(Object.hasOwn(p.recipeOverrides,r.id))return p.recipeOverrides[r.id];return groups(r).every(group=>group.some(id=>unlocked(p,id)));}
function reason(r){const p=state.profile;const names=[...new Set(groups(r).filter(group=>!p||!group.some(id=>unlocked(p,id))).flat().flatMap(id=>catalog.requirements[id]||[]).map(id=>catalog.schematics[id]?.name||id))];return '미해금 필요: '+r.name+' ('+(names.join(' / ')||'필요 마일스톤/연구 미확인 · 수동 편집 가능')+')';}
function missing(d,item){const list=d.recipes.filter(r=>r.products.some(p=>p.item===item)&&r.machines.length&&!allowed(r));return list.length?list.map(reason).join(' / '):'';}
function blocked(d,item,seen=new Set()){if(d.items[item]?.resource||seen.has(item))return '';const path=new Set(seen);path.add(item);const all=d.recipes.filter(r=>r.machines.length&&r.products.some(p=>p.item===item)),available=all.filter(allowed);if(!all.length)return '';if(!available.length)return all.map(reason).join(' / ');const failures=available.map(r=>r.ingredients.map(p=>blocked(d,p.item,path)).filter(Boolean));return failures.some(a=>!a.length)?'':[...new Set(failures.flat())].join(' / ');}
function filtered(d){if(!state.enabled)return d;const old=cache.get(d);if(old?.revision===revision)return old.data;const data={...d,recipes:d.recipes.filter(allowed),unlockOriginal:d};cache.set(d,{revision,data});return data;}
function assertRecipe(r){if(r&&!allowed(r))throw Error(reason(r));}
function set(v){const next={...state,...v};if(v.profile!==undefined)next.profile=v.profile===null?null:validate(v.profile);state=next;revision++;return state;}
function tierList(mode,kind){const list=catalog.tiers.filter(t=>t.kind===kind&&(t.mode==='vanilla'||mode==='sfplus'));const by=new Map();for(const t of list)by.set(t.id,t);return [...by.values()].sort((a,b)=>a.capacity-b.capacity||a.id.localeCompare(b.id));}
function tier(mode,kind){const all=tierList(mode,kind),id=state.tiers[mode+'-'+kind];if(id)return all.find(t=>t.id===id)||all[0];const p=state.profile;if(p){const unlocked=all.filter(t=>t.recipes.some(id=>Object.hasOwn(p.recipeOverrides,id)?p.recipeOverrides[id]:p.recipes.includes(id)||(!p.recipeManagerPresent&&(catalog.requirements[id]||[]).some(s=>p.schematics.includes(s)))));return unlocked.at(-1)||all[0];}return all.at(-1);}
function capacity(d,item,amount,mode){mode??=d.mode==='vanilla'||d===root.SF_DATA?'vanilla':'sfplus';const kind=/LIQUID|GAS/.test(d.items[item]?.form)?'pipe':'belt',t=tier(mode,kind),lines=Number.isFinite(amount)&&t?.capacity>0?Math.max(1,Math.ceil((amount-1e-7)/t.capacity)):null;return {kind,tier:t,capacity:t?.capacity,lines,over:lines>1,label:t?(kind==='pipe'?'파이프':'벨트')+' Mk.'+(/Mk\.?\s*(\d+)/i.exec(t.name+' '+t.id)?.[1]||1)+' '+lines+'줄 필요':''};}
const api={extract,validate,allowed,reason,missing,blocked,filtered,assertRecipe,set,get:()=>state,revision:()=>revision,tierList,tier,capacity,catalog};if(typeof module!=='undefined')module.exports=api;else root.SFUnlocks=api;
})(typeof window==='undefined'?globalThis:window);
