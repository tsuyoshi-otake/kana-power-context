// Geometry proposes locations, but a tighter cut must not erase the original.
export function unionCuts(old, adjusted) {
 const key = q => [q.box.x,q.box.y,q.box.width,q.box.height,q.box.mark??''].join(',');
 const seen=new Set(old.map(key));
 return [...old,...adjusted.filter(q=>!seen.has(key(q)))];
}
const han = c=> /^[\u3400-\u9fff]$/u.test(c);
// Read only the existing local lexical weights. A candidate needs optical
// support. No proposals are generated from a dictionary lookup alone.
export function supportFor(graph,e,reader,count){
 const left=graph.base[e.first-1]?.choices?.[0]??'';
 const right=graph.base[e.last+1]?.choices?.[0]??'';
 const {symbols}=reader.language;
 const v=e.raw??e.opt?.vision??e.checked??e.base;
 if(!v?.scores?.length || !v.scores.slice(0,4).some(x=>x.id<6359))return null;
 const head=v.scores[0].score, support=new Map();
 for(const {id,score}of v.scores.slice(0,48)){
  const c=symbols[id];
  if(id>=6359||!han(c)||head-score>7.5)continue;
  const a=left?count(left,c):0,b=right?count(c,right):0;
  const m=reader.pair(left,c),n=reader.pair(c,right);
  const strong=Math.max(a,b,m,n)>0;
  if(!strong&&head-score>3.2)continue;
  const unigram=count('',c);
  const value=(unigram>0 ? 0.5*Math.min(1,unigram/2) : (id>=2965 ? -0.75:-.24))+
     .55*(Math.min(2,a)+Math.min(2,b))+.43*(m+n);
  support.set(c,{value,extra:strong&&head-score<5.5+Math.min(2,value)});
 }
 return support;
}

// Compare optical shortlists from the first crop, the proposed cut and
// the second readout. The best within-view difference is scale-invariant
// under additive logit shifts. Never introduce a symbol from text alone.
export function extendHan(e, symbols) {
  const pool = new Set([e.raw, e.opt?.vision, e.checked, e.base, e.initial]);
  e.links ??= new Map();
  for (const vision of pool) {
    if (!(vision?.scores?.length > 1)) continue;
    for (const q of vision.scores.slice(0,48)) {
      if (q.id >= 6359) continue;
      const ch = symbols[q.id];
      const old = e.links.get(ch);
      if (!ch || (old?.extra && !old.slow)) continue;
      const gap = vision.scores[0].score - q.score;
      if (gap <= 11.5 && (!old?.slow || old.gap > gap))
        e.links.set(ch, {extra: true, slow: true, gap});
    }
  }
}
