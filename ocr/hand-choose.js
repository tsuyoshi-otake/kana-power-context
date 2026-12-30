// Keep the path score fixed. Adding log evidence directly to the path
// would reward splitting one glyph into two common ones.
const kanji=c=>/^[\u3400-\u9fff]$/u.test(c);
export function revisit(selected, reader, counts){
 const edges=selected.filter(e=>e.list[0].c);
 const choices=edges.map(e=>{
  const top=e.list[0];
  if(!kanji(top.c))return [top];
  return e.list.filter(x=>kanji(x.c)&&top.score-x.score<=6).slice(0,12);
 });
 // Decode only runs of kanji. A neighbouring cell with no alternative
 // can still support a word. No letter can be introduced by the lexicon.
 const pair=(a,b)=>kanji(a)&&kanji(b)?(.63*reader.pair(a,b)+.78*Math.min(2.5,counts(a,b))):0;
 const local=(c)=>kanji(c)?(counts('',c)>0?.35*Math.min(2.5,counts('',c)):-.3):0;
 const before=[],after=[];
 for(let i=0;i<edges.length;i++){
  before.push(choices[i].map(q=>i?Math.max(...choices[i-1].map((p,j)=>before[i-1][j]+p.score+local(p.c)+pair(p.c,q.c))):0));
 }
 for(let i=edges.length-1;i>=0;i--){
  after[i]=choices[i].map(q=>i+1<edges.length?Math.max(...choices[i+1].map((p,j)=>after[i+1][j]+p.score+local(p.c)+pair(q.c,p.c))):0);
 }
 for(let i=0;i<edges.length;i++){
  if(choices[i].length<2)continue;
  const e=edges[i],best=e.list[0].score;
  const h=choices[i].map((q,j)=>({c:q.c,score:q.score+local(q.c)+before[i][j]+after[i][j]})).sort((a,b)=>b.score-a.score);
  const delta=best-h[0].score;
  const rest=e.list.filter(q=>!choices[i].includes(q));
  e.list=[...h.map(q=>({c:q.c,score:q.score+delta})),...rest].sort((a,b)=>b.score-a.score);
 }
}
