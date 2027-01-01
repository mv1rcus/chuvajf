'use strict';
const W=720,H=1280,c=document.querySelector('#video'),g=c.getContext('2d',{alpha:false,willReadFrequently:true});g.scale(c.width/W,c.height/H);
const dark='#060f20',white='#f1faff',cyan='#2bbaf4',pale='#b1cddd',orange='#ffdd61';
const names=['JUIZ DE FORA','MATIAS BARBOSA','SANTOS DUMONT','LIMA DUARTE'];
const ids=[3136702,3140803,3160702,3138609];
const locations=[[-21.7595,-43.3398],[-21.870,-43.319],[-21.456,-43.552],[-21.842,-43.794]];
const pops=['569588','14590','43054','17847'];
const cityOnset=[9.95,11.05,12.15];
const sat=v=>Math.min(1,Math.max(0,v)),ease=v=>1-(1-sat(v))**3,smooth=v=>{v=sat(v);return v*v*(3-2*v)};
const spring=v=>{v=sat(v);return v>=1?1:1-Math.exp(-7.8*v)*Math.cos(10.4*v)};
const lerp=(a,b,v)=>a+(b-a)*v;
let seed=78511;function random(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
const rain=Array.from({length:108},()=>[random()*900,random()*1500,230+random()*440,22+random()*66,.17+random()*.59]);
const humanDate='SEX 18 DEZ 2026';
const dates=(t)=>{text(humanDate,360,93,24,pale,false);text('PRÉVIA • NÃO PUBLICAR',360,1163,18,pale,false)};
function text(s,x,y,n,fill=white,bold=true,opts={}){
 if(captureMode)return;
 g.save();g.globalAlpha*=opts.alpha??1;g.font=`${bold?'700':'500'} ${n}px ${bold?'Arial':'Melange, Arial'}`;g.textAlign=opts.align||'center';g.textBaseline='middle';g.lineJoin='round';g.strokeStyle=opts.stroke||'#061321';g.lineWidth=opts.line??3;if(g.lineWidth>0)g.strokeText(s,x,y);g.fillStyle=fill;g.fillText(s,x,y);g.restore();
}
function lineIn(s,x,y,n,fill,k,bold=true,dx=0){const v=spring(k),a=ease(k);text(s,x+(1-v)*dx,y+(1-v)*46,Math.max(1,n*(.89+.11*v)),fill,bold,{alpha:a})}
function dot(x,y,r,col){g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=col;g.fill()}
function rule(x,y,w,col){if(w<=0)return;g.fillStyle=col;g.fillRect(x-w/2,y,w,3)}
function bg(t){const grad=g.createRadialGradient(365+132*Math.sin(t*1.61),590+74*Math.sin(t*1.28),2,365+132*Math.sin(t*1.61),590+74*Math.sin(t*1.28),690);grad.addColorStop(0,'#173d70');grad.addColorStop(.52,'#09192e');grad.addColorStop(1,'#06101f');g.fillStyle=grad;g.fillRect(0,0,W,H);
 for(const [x0,y0,s,k,a] of rain){const y=(y0+t*s)%1490-90,x=((x0-.20*(y0+t*s))%860+860)%860-90;g.beginPath();g.moveTo(x+.19*k,y-k);g.lineTo(x,y);g.strokeStyle=`rgba(126,188,239,${a})`;g.lineWidth=k>70?4.0:2.1;g.stroke()}}
const img=src=>new Promise((res,rej)=>{const i=new Image();i.onerror=rej;i.onload=()=>res(i);i.src=src});
const era=[0,1,2,3,4];
const merc=([lon,lat])=>[((lon+180)/360*2048-773)*256,((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*2048-1147)*256];
let terrain,radars,regions,icons,oi=null;
const ready=Promise.all([img('assets/terrain-full.jpg'),Promise.all(era.map((_,i)=>img(`assets/wide-radar${i}.png`))),Promise.all(ids.map(n=>fetch(`assets/${n}.json`).then(r=>r.json()).then(j=>j.features.flatMap(f=>(f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates).map(p=>p[0].map(merc)))))),Promise.all(['chuva','granizo','vento'].map(n=>img(`assets/${n}.png`))),document.fonts.load('500 20px Melange'),Promise.all(['orient-tower','orient-street','outro-storm'].map(n=>img(`assets/${n}.jpg`)))]).then(([a,b,d,ic,,oiAll])=>{oi=oiAll;const buf=document.createElement('canvas');buf.width=a.width;buf.height=a.height;const bc=buf.getContext('2d');bc.filter='brightness(.92) saturate(.83)';bc.drawImage(a,0,0);terrain=buf;radars=b;regions=d;icons=ic});
const points=locations.map(([a,b])=>merc([b,a]));
function panel(x,y,w,h,fill='#0c2032',border='#25516e'){g.beginPath();g.roundRect(x,y,w,h,15);g.fillStyle=fill;g.fill();g.lineWidth=2;g.strokeStyle=border;g.stroke()}
// Onsets from the spoken WAV plus the 50 ms offset at audio mix. Use the same cue for name and municipal highlight.
const cityOnsets=[9.95,11.05,12.15];
const cityIndex=t=>t>=cityOnsets[2]?2:t>=cityOnsets[1]?1:t>=cityOnsets[0]?0:-1;
const soft=v=>{v=sat(v);return v*v*v*(v*(v*6-15)+10)};
const ink='#0b151f', ice='#b9e7ec', aqua='#8be1ee', fog='#b8cbd0', amber='#ffdd61';
const tests={radarFirst:true,originalBed:true};
const radar={available:true,preview:false,labels:['31/12']};
const S={first:0,impacts:9.05,tip:18.30,hook:23.75,out:23.75,comment:25.50,like:27.25,link:30.30,duration:33.30};
const stage=S;
let captureMode=false;
function word(s,x,y,n,fill=white,bold=true){text(s,x,y,n,fill,bold,{line:0})}
function wash(rgb,a,b,c,d){const z=g.createLinearGradient(0,0,0,H);for(const [p,v] of [[0,a],[.29,b],[.60,c],[1,d]])z.addColorStop(p,`rgba(${rgb},${v})`);return z}
function rounded(x,y,w,h,r,fill,stroke=null,lw=1){g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=fill;g.fill();if(stroke){g.strokeStyle=stroke;g.lineWidth=lw;g.stroke()}}
function pill(label,y,n=18){g.font=`700 ${n}px Arial`;const w=g.measureText(label).width+45;rounded(360-w/2,y-17,w,34,17,'#1d1c17','#a89548',1.1);word(label,360,y+1,n,amber)}
function slate(){g.fillStyle=ink;g.fillRect(0,0,W,H)}
const polygons=()=>regions[0];
const mapLayer=document.createElement('canvas');mapLayer.width=W;mapLayer.height=H;const m=mapLayer.getContext('2d');
function sceneMap(t){
 // Fly in from a regional view, then settle toward the verified city centre. Coordinates share the reprojection with the radar.
 const camT=t<2.64?t-.23*soft((t-1.88)/.76):t<5.72?2.41:2.41+12.34*soft((t-5.72)/9.03);
 const place=soft(t/13.9), late=soft((t-8.0)/6.25), lift=soft((t-9.28)/1.35);
 const wide=soft((t-9.25)/.95)*(1-soft((t-12.60)/1.20));
 const ccx=(points[0][0]+points[1][0]+points[2][0]+points[3][0])/4, ccy=(points[0][1]+points[1][1]+points[2][1]+points[3][1])/4;
 const cx=lerp(978+23*soft(t/3.3),ccx,.65*wide),cy=lerp(938+22*soft(t/4.4),ccy,.65*wide),zoom=(.50+.008*soft(t/4.2)-.029*lift)*(1-.34*wide);
 const anchor=693+62*lift, centre=360;
 const cueStart=1.15, tilt=soft((t-cueStart)/.88)*(1-soft((t-4.96)/1.42)), raise=soft((t-cueStart-.04)/.79)*(1-soft((t-4.87)/1.17));
 const base=p=>[(p[0]-cx)*zoom+centre,(p[1]-cy)*zoom+anchor];const [x,y]=base([0,0]);
 const px0=360,py0=735, ca=Math.cos(.13*tilt), sa=Math.sin(.13*tilt), squeez=1-.28*tilt;
 const matrix=[ca,sa,-sa-.19*tilt,ca*squeez];const [a,b,c,d]=matrix;
 const tx=px0-a*px0-c*py0+13*tilt,ty=py0-b*px0-d*py0+18*tilt;
 const project=([u,v],z=0)=>[a*u+c*v+tx-12*z,b*u+d*v+ty-78*z];
 const xy=(p,z=0)=>project(base(p),z);
 const path=(pts)=>{g.beginPath();pts.forEach((q,i)=>i?g.lineTo(...q):g.moveTo(...q));g.closePath()};
 slate();g.save();g.transform(a,b,c,d,tx,ty);
 const [txfull,tyfull]=base([-1280,-1792]);const tw=5120*zoom,th=6144*zoom;
 g.drawImage(terrain,txfull,tyfull,tw,th);
 const [rx,ry]=base([-1280,-2816]),radsize=8192*zoom;
 const span=2.94,last=radars.length-1,frame=Math.min(last,Math.floor(t/span)),aft=Math.min(last,frame+1),blend=aft===frame?0:soft(((t%span)-(span-.32))/.32);
 g.globalAlpha=1-blend;g.drawImage(radars[frame],rx,ry,radsize,radsize);if(aft!==frame){g.globalAlpha=blend;g.drawImage(radars[aft],rx,ry,radsize,radsize)}g.restore();
 const scrim=g.createLinearGradient(0,0,0,H);for(const [h,o] of [[0,.16],[.15,.40],[.34,.34],[.47,.12],[.64,.01],[.89,.06],[1,.14]])scrim.addColorStop(h,`rgba(8,17,24,${o})`);g.fillStyle=scrim;g.fillRect(0,0,W,H);
 const pulse=.33+.67*(.5+.5*Math.cos((t-3.0)*2*Math.PI/3.3))**2;
 for(const poly of polygons()){
  const floor=poly.map(p=>xy(p,0)),outline=poly.map(p=>xy(p,raise));let len=0;
  if(raise>.002){
   path(floor);g.fillStyle=`rgba(1,10,16,${.31*raise})`;g.fill();g.lineWidth=1.3;g.strokeStyle=`rgba(122,184,202,${.56*raise})`;g.stroke();
   const face=g.createLinearGradient(350,590,390,855);face.addColorStop(0,'#224358');face.addColorStop(.67,'#19485b');face.addColorStop(1,'#112d42');
   const faces=[];for(let i=1;i<floor.length;i++)faces.push([floor[i-1],floor[i],outline[i],outline[i-1]]);
   faces.sort((p,q)=>p[0][1]+p[1][1]-q[0][1]-q[1][1]);
   for(const pts of faces){path(pts);g.fillStyle=face;g.fill();g.strokeStyle=face;g.lineWidth=.45;g.stroke()}
   path(outline);const top=g.createLinearGradient(202,527,560,735);top.addColorStop(0,'#254f5e');top.addColorStop(1,'#17333f');g.fillStyle=top;g.globalAlpha=Math.min(1,raise*1.3);g.fill();g.globalAlpha=1;
   // Use land texture only on the raised face. Actual radar remains on the registered ground plane.
   g.save();path(outline);g.clip();g.globalAlpha=.34*raise;g.transform(a,b,c,d,tx-12*raise,ty-78*raise);g.drawImage(terrain,txfull,tyfull,tw,th);g.restore();
  }
  path(outline);for(let i=1;i<outline.length;i++)len+=Math.hypot(outline[i][0]-outline[i-1][0],outline[i][1]-outline[i-1][1]);
  g.closePath();g.fillStyle='rgba(10,19,23,.26)';g.fill();g.lineJoin='round';
  for(const [w,c] of [[14,`rgba(72,197,226,${.06+.11*pulse})`],[7,`rgba(79,205,232,${.13+.28*pulse})`],[3.25,'rgba(115,222,243,.75)'],[1.25,'#b3e4f3']]){g.strokeStyle=c;g.lineWidth=w;g.stroke()}
  g.save();g.lineCap='round';const phase=(t/5.4+.07)%1;
  for(const [span,width,color] of [[.22,13,`rgba(110,223,247,${.17+.19*pulse})`],[.22,6,`rgba(131,232,250,${.40+.34*pulse})`],[.15,3.6,'#c5f6ff'],[.075,2.6,'#f1fcff']]){
   g.setLineDash([len*span,len*(1-span)]);g.lineDashOffset=-len*(phase+.22-span);g.lineWidth=width;g.strokeStyle=color;g.stroke();
  }g.restore();
 }
 const [px,py]=xy(points[0],raise); const cue=soft((t-1.15)/.15)*(1-soft((t-1.80)/.83))+.67*soft((t-6.57)/.18)*(1-soft((t-7.14)/.91))+.45*soft((t-13.26)/.17)*(1-soft((t-13.69)/.75));
 g.beginPath();g.arc(px,py,10+15*cue,0,2*Math.PI);g.strokeStyle=`rgba(171,229,239,${.48+.45*cue})`;g.lineWidth=1.5;g.stroke();dot(px,py,3.5,'#dff9fb');const jfLab=()=>{g.save();g.shadowColor='rgba(4,12,18,.95)';g.shadowBlur=5;g.shadowOffsetY=1;word('JUIZ DE FORA',px,py+30,18,'#f0fbfe');word('569588 habitantes',px,py+47,11,'#ddf1f3',false);g.restore();};
 phased(t,1.12,9.30,jfLab,.51,.30,6);phased(t,13.45,S.tip+.02,jfLab,.40,.49,6);
 const cvals=cityOnset.map(o=>soft((t-o)/.40)*(1-soft((t-13.30)/.55)));
 let cbest=-1;for(let k=0;k<cvals.length;k++)if(cvals[k]>.85)cbest=k;
 const cmax=cbest>=0?cvals[cbest]:0;
 for(let ri=1;ri<regions.length;ri++){
  const r2=cvals[ri-1];
  if(r2<.01)continue;
  for(const poly of regions[ri]){
   const fl=poly.map(q=>xy(q,0)),ol=poly.map(q=>xy(q,r2));
   path(fl);g.fillStyle=`rgba(1,10,16,${.28*r2})`;g.fill();
   const faces=[];for(let i=1;i<fl.length;i++)faces.push([fl[i-1],fl[i],ol[i],ol[i-1]]);
   faces.sort((q,w)=>q[0][1]+q[1][1]-w[0][1]-w[1][1]);
   for(const pts of faces){path(pts);g.fillStyle='#224358';g.fill();g.strokeStyle='#224358';g.lineWidth=.45;g.stroke()}
   path(ol);const tpg=g.createLinearGradient(202,527,560,735);tpg.addColorStop(0,'#254f5e');tpg.addColorStop(1,'#17333f');g.fillStyle=tpg;g.globalAlpha=Math.min(1,r2*1.25);g.fill();g.globalAlpha=1;
   g.save();path(ol);g.clip();g.globalAlpha=.34*r2;g.transform(a,b,c,d,tx-12*r2,ty-78*r2);g.drawImage(terrain,txfull,tyfull,tw,th);g.restore();
   g.closePath();g.fillStyle='rgba(10,19,23,.26)';g.fill();g.lineJoin='round';
   for(const [w,c] of [[14,`rgba(72,197,226,${.06+.11*pulse})`],[7,`rgba(79,205,232,${.13+.28*pulse})`],[3.25,'rgba(115,222,243,.75)'],[1.25,'#b3e4f3']]){g.strokeStyle=c;g.lineWidth=w;g.stroke()}
   g.save();g.lineCap='round';const ph2=(t/5.4+.07)%1;
   for(const [sp2,wd2,cl2] of [[.22,13,`rgba(110,223,247,${.17+.19*pulse})`],[.22,6,`rgba(131,232,250,${.40+.34*pulse})`],[.15,3.6,'#c5f6ff'],[.075,2.6,'#f1fcff']]){
    let ln2=0;for(let i2=1;i2<ol.length;i2++)ln2+=Math.hypot(ol[i2][0]-ol[i2-1][0],ol[i2][1]-ol[i2-1][1]);
    g.setLineDash([ln2*sp2,ln2*(1-sp2)]);g.lineDashOffset=-ln2*(ph2+.22-sp2);g.lineWidth=wd2;g.strokeStyle=cl2;g.stroke();}
   g.restore();
   let sx=0,sy=0,my=-1e9;for(const q of ol){sx+=q[0];sy+=q[1];if(q[1]>my)my=q[1]}sx/=ol.length;sy/=ol.length;
   if(cbest===ri-1&&cmax>.85){g.save();g.globalAlpha*=Math.min(1,(r2-.82)*5.6);
    g.shadowColor='rgba(4,12,18,.95)';g.shadowBlur=5;g.shadowOffsetY=1;
    word(names[ri],sx,my+24,18,'#f0fbfe');word(pops[ri]+' habitantes',sx,my+41,11,'#ddf1f3',false);g.restore();
    dot(sx,sy,3.5,'#dff9fb');}
  }
 }
 phased(t,.50,S.tip+.02,()=>{text('RADAR OBSERVADO · 31/12 · 11:50–12:30',360,1044,12,'#d8eef2',true,{line:2.2});text('AVISO INMET 56942',360,1068,14,'#edf7f9',true,{line:2.3});text('RAINVIEWER  /  NASA GIBS · LANDSAT WELD  /  IBGE',360,1094,12,'#e5f5f6',false,{line:3});},.6,.43,5);
}
function phased(t,start,stop,fn,a=.42,b=.39,dy=12){
 const u=soft((t-start)/a),v=soft((stop-t)/b);if(u*v<=0)return;g.save();g.globalAlpha*=u*v;g.translate(0,dy*(1-u)-.55*dy*(1-v));fn();g.restore();
}
function title(t){
 phased(t,.06,9.02,()=>word('Risco de tempestade',360,278,51,white),.60);
 phased(t,.53,9.02,()=>word('ATÉ 23H59 BRT',360,347,30,white),.56);
}
function hexPath(cx,cy,r){g.beginPath();for(let i=0;i<6;i++){const a=Math.PI/180*(60*i-90),px=cx+r*Math.cos(a),py=cy+r*Math.sin(a);i?g.lineTo(px,py):g.moveTo(px,py)}g.closePath()}
function cloudGlyph(cx,cy,r){g.beginPath();g.arc(cx-r*.46,cy+r*.12,r*.46,Math.PI*.52,Math.PI*1.48);g.arc(cx-r*.04,cy-r*.30,r*.60,Math.PI*1.06,Math.PI*1.94);g.arc(cx+r*.52,cy+r*.02,r*.44,Math.PI*1.52,Math.PI*.48);g.closePath();g.stroke()}
function glyph(i,cx,cy,r){
 hexPath(cx,cy,r);const bg=g.createLinearGradient(cx-r,cy-r,cx+r,cy+r);bg.addColorStop(0,'#14394f');bg.addColorStop(1,'#081d2b');g.fillStyle=bg;g.fill();
 g.lineWidth=2.6;g.strokeStyle='#63cfe8';g.stroke();
 hexPath(cx,cy,r-3.6);g.lineWidth=1;g.strokeStyle='rgba(126,216,240,.40)';g.stroke();
 g.save();g.lineCap='round';g.lineJoin='round';g.strokeStyle='#eafcff';g.fillStyle='#eafcff';g.lineWidth=3.2;const u=r/33;
 if(i===0){cloudGlyph(cx,cy-5*u,11*u);for(const [dx,dy] of [[-7,7],[-1,10],[5,7]]){g.beginPath();g.moveTo(cx+dx*u,cy+dy*u);g.lineTo(cx+(dx-2.4)*u,cy+(dy+9)*u);g.stroke()}}
 else if(i===1){cloudGlyph(cx,cy-5*u,11*u);for(const [dx,dy] of [[-6.8,9],[0,11.8],[6.8,9]]){g.beginPath();g.moveTo(cx+dx*u,cy+(dy-2.6)*u);g.lineTo(cx+(dx+3.1)*u,cy+dy*u);g.lineTo(cx+dx*u,cy+(dy+3.1)*u);g.lineTo(cx+(dx-3.1)*u,cy+dy*u);g.closePath();g.fill()}}
 else{for(const [dy,len] of [[-8,19],[0,25],[8,15]]){g.beginPath();g.moveTo(cx-13*u,cy+dy*u);g.lineTo(cx-13*u+len*u,cy+dy*u);g.stroke();g.beginPath();g.arc(cx-13*u+len*u,cy+(dy-4.4)*u,4.4*u,Math.PI*.5,Math.PI*1.5,true);g.stroke()}}
 g.restore();
}
function riskIcon(i,x,t,cue,main,sub){
 phased(t,cue-.07,S.tip+.05,()=>{glyph(i,x,485,33);word(main,x,541,23,white);word(sub,x,569,18,i===2?ice:fog);},.33,.48,13);
}
function risks(t){
 phased(t,9.05,S.tip+.02,()=>word('Previsão de tempestade',360,257,49,white),.42);
 phased(t,9.12,S.tip+.02,()=>word('Juiz de Fora',360,321,63,aqua),.43);
 phased(t,9.18,S.tip+.02,()=>word('OS RISCOS DO AVISO',360,395,18,white),.43);
 riskIcon(0,170,t,14.30,'Chuva','Forte');riskIcon(1,360,t,15.15,'Granizo','Pode cair');riskIcon(2,550,t,16.00,'Rajadas','Até 60 km/h');
}
function studioBackdrop(t,withRain){slate();const z=g.createRadialGradient(359,640,32,359,640,502);z.addColorStop(0,withRain?'#16434e':'#11323e');z.addColorStop(.42,withRain?'#112d3b':'#102833');z.addColorStop(1,'#0b151f');g.fillStyle=z;g.fillRect(0,0,W,H);if(!withRain)return;
 g.save();const bounds=g.createRadialGradient(360,635,65,360,635,509);bounds.addColorStop(0,'rgba(87,180,211,.19)');bounds.addColorStop(1,'rgba(87,180,211,0)');g.strokeStyle=bounds;g.lineCap='round';
 for(let i=0;i<rain.length;i++){const j=rain[i],y=(j[1]+(t-19.8)*j[2]*.52)%1130+70,x=(j[0]+1080+(i%11)*43)%780-30;g.lineWidth=i%9===0?2.15:.95;const q=14+j[3]*.47;g.beginPath();g.moveTo(x+q*.31,y-q);g.lineTo(x,y);g.stroke()}g.restore();}
function hexBase(cx,cy,r){hexPath(cx,cy,r);const bg=g.createLinearGradient(cx-r,cy-r,cx+r,cy+r);bg.addColorStop(0,'#14394f');bg.addColorStop(1,'#081d2b');g.fillStyle=bg;g.fill();g.lineWidth=2.6;g.strokeStyle='#63cfe8';g.stroke();hexPath(cx,cy,r-3.6);g.lineWidth=1;g.strokeStyle='rgba(126,216,240,.40)';g.stroke();}
function pylonGlyph(cx,cy,r){hexBase(cx,cy,r);g.save();g.lineCap='round';g.lineJoin='round';g.strokeStyle='#eafcff';g.lineWidth=3.0;const u=r/33;
 g.beginPath();
 g.moveTo(cx-10*u,cy+15*u);g.lineTo(cx-3.6*u,cy-8*u);g.lineTo(cx+3.6*u,cy-8*u);g.lineTo(cx+10*u,cy+15*u);
 g.moveTo(cx-13*u,cy-8*u);g.lineTo(cx+13*u,cy-8*u);
 g.moveTo(cx-8.2*u,cy+5*u);g.lineTo(cx+8.2*u,cy+5*u);
 g.moveTo(cx-9.6*u,cy+10*u);g.lineTo(cx+9.6*u,cy+10*u);
 g.moveTo(cx-6.6*u,cy-2*u);g.lineTo(cx+6.6*u,cy-2*u);
 g.moveTo(cx-7.2*u,cy-8*u);g.lineTo(cx-2.2*u,cy+5*u);g.moveTo(cx+7.2*u,cy-8*u);g.lineTo(cx+2.2*u,cy+5*u);
 g.stroke();
 g.beginPath();for(const dx of [-11,-5.5,0,5.5,11]){g.moveTo(cx+dx*u,cy-8*u);g.lineTo(cx+dx*u,cy-13*u);}g.stroke();g.restore();}
function boardGlyph(cx,cy,r){hexBase(cx,cy,r);g.save();g.lineCap='round';g.lineJoin='round';g.strokeStyle='#eafcff';g.lineWidth=3.0;const u=r/33;
 g.beginPath();g.roundRect(cx-14*u,cy-13*u,28*u,15*u,2.6*u);g.stroke();
 g.beginPath();g.moveTo(cx-4.5*u,cy+2*u);g.lineTo(cx-4.5*u,cy+15*u);g.moveTo(cx+4.5*u,cy+2*u);g.lineTo(cx+4.5*u,cy+15*u);g.stroke();
 g.lineWidth=2.4;g.beginPath();g.moveTo(cx-9*u,cy-8.4*u);g.lineTo(cx+4*u,cy-8.4*u);g.moveTo(cx-9*u,cy-3.6*u);g.lineTo(cx+9*u,cy-3.6*u);g.stroke();g.restore();}
function drawCover(im,zoom,ox,oy,alpha=1){const sc=Math.max(W/im.width,H/im.height)*zoom,dw=im.width*sc,dh=im.height*sc;g.save();g.globalAlpha*=alpha;g.drawImage(im,(W-dw)/2+ox,(H-dh)/2+oy,dw,dh);g.restore();}
function stormRain(t,amt=1){g.save();g.lineCap='round';
 for(let i=0;i<rain.length;i++){const j=rain[i],sp=780+j[2]*1.9;
  const y=((j[1]+t*sp)%1980)-340,x=((j[0]-t*300+(i%7)*90)%920+920)%920-100;
  const len=36+j[3]*1.6;
  g.beginPath();g.moveTo(x,y);g.lineTo(x-len*.30,y+len);
  g.strokeStyle=`rgba(198,226,236,${(.05+j[4]*.15)*amt})`;g.lineWidth=i%9===0?2.6:1.1;g.stroke();}
 g.restore();}

// ---- Fecho com o radar embaçado como fundo (pedido do Marcus, 31/12) ----
let endShot=null;
function makeEndShot(){captureMode=true;try{sceneMap(9.0);title(9.0);risks(9.0);}finally{captureMode=false}const cv=document.createElement('canvas');cv.width=W;cv.height=H;cv.getContext('2d').drawImage(c,0,0,cv.width,cv.height);endShot=cv;}
let radarBoost=[];
function boostRadar(i){
 if(radarBoost[i])return radarBoost[i];
 const im=radars[i],cv=document.createElement('canvas');cv.width=im.width;cv.height=im.height;
 const k=cv.getContext('2d');
 for(let n=0;n<2;n++){k.globalCompositeOperation='lighter';k.drawImage(im,0,0);}
 radarBoost[i]=cv;return cv;
}
function radarEnd(t){
 const u=Math.max(0,t-S.tip);
 const z=1.06+.014*u;
 g.save();
 if(endShot){
  g.filter='blur(16px) saturate(1.48) brightness(1.18)';
  const w=W*z,h=H*z;
  g.drawImage(endShot,(W-w)/2+10*Math.sin(u*.30),(H-h)/2-8*Math.cos(u*.24),w,h);
  g.filter='none';
  // eco do radar em bloom, para o radar continuar vivo por cima do desfoque
  const span=2.94,last=radars.length-1,frame=Math.min(last,Math.floor(t/span)),aft=Math.min(last,frame+1),blend=aft===frame?0:soft(((t%span)-(span-.32))/.32);
  const rw=W*1.35,rh=rw,rx=(W-rw)/2+16*Math.sin(u*.35),ry=(H-rh)/2-40+14*Math.cos(u*.28);
  g.globalCompositeOperation='lighter';
  g.filter='blur(26px) saturate(1.5) brightness(1.6)';
  g.globalAlpha=.55;g.drawImage(radars[frame],rx,ry,rw,rh);
  if(aft!==frame){g.globalAlpha=.55*blend;g.drawImage(radars[aft],rx,ry,rw,rh)}
  g.filter='none';g.globalAlpha=1;g.globalCompositeOperation='source-over';
 }
 g.fillStyle='rgba(5,16,30,.32)';g.fillRect(0,0,W,H);
 const vig=g.createRadialGradient(360,800,130,360,800,900);vig.addColorStop(0,'rgba(4,12,22,0)');vig.addColorStop(1,'rgba(3,10,18,.66)');g.fillStyle=vig;g.fillRect(0,0,W,H);
 g.restore();
}
function orient(t){
 const u=Math.max(0,t-S.tip),a2=soft((u-2.55)/.42),a1=1-a2;
 radarEnd(t);
 stormRain(t,.42);
 const top=g.createLinearGradient(0,0,0,H*.62);top.addColorStop(0,'rgba(6,14,22,.54)');top.addColorStop(.55,'rgba(6,14,22,.26)');top.addColorStop(1,'rgba(6,14,22,0)');g.fillStyle=top;g.fillRect(0,0,W,H*.62);
 const bot=g.createLinearGradient(0,H*.70,0,H);bot.addColorStop(0,'rgba(6,14,22,0)');bot.addColorStop(1,'rgba(6,14,22,.55)');g.fillStyle=bot;g.fillRect(0,H*.70,W,H*.30);
 const v=soft((t-S.tip+.06)/.5)*(1-soft((t-S.out)/.40));g.save();g.globalAlpha=v;
 pill('ORIENTAÇÃO DO INMET',408,18);
 word('Com vento forte,',360,470,52,white);
 word('não estacione perto',360,540,52,aqua);
 word('de torres e placas',360,606,46,white);
 text('torres de transmissão e placas de publicidade',360,1008,19,'#eef8fa',false,{line:3});
 g.restore();
}
function brand(y){g.font='700 30px Arial';const a=g.measureText('Chuva').width,b=g.measureText('JF').width, x=360-(a+b)/2;word('Chuva',x+a/2,y,30,white);word('JF',x+a+b/2,y,30,aqua)}
function mapBackdrop(){
 const sy0=Math.round(terrain.height*.04),sh=Math.round(terrain.height*.66),sw=terrain.width;
 const sc=Math.max(W/sw,H/sh);
 g.drawImage(terrain,0,sy0,sw,sh,(W-sw*sc)/2,(H-sh*sc)/2,sw*sc,sh*sc);
 const tg=g.createLinearGradient(0,0,0,H);tg.addColorStop(0,'rgba(6,15,26,.90)');tg.addColorStop(.30,'rgba(6,15,26,.52)');tg.addColorStop(.72,'rgba(6,15,26,.44)');tg.addColorStop(1,'rgba(6,15,26,.78)');g.fillStyle=tg;g.fillRect(0,0,W,H);
 const vig=g.createRadialGradient(360,760,150,360,760,820);vig.addColorStop(0,'rgba(6,15,26,0)');vig.addColorStop(1,'rgba(4,10,17,.72)');g.fillStyle=vig;g.fillRect(0,0,W,H);
}
function bubbleIcon(x,y,r,col){g.save();g.strokeStyle=col;g.lineWidth=2.4;g.lineJoin='round';g.beginPath();g.roundRect(x-r,y-r*.78,r*2,r*1.56,r*.42);g.stroke();g.beginPath();g.moveTo(x-r*.42,y+r*.78);g.lineTo(x-r*.60,y+r*1.14);g.lineTo(x-r*.06,y+r*.78);g.stroke();g.restore();}
function heartIcon(x,y,r,col){g.save();g.fillStyle=col;const s=r/13;g.beginPath();g.moveTo(x,y+11*s);g.bezierCurveTo(x-15*s,y-1*s,x-11*s,y-13*s,x,y-5*s);g.bezierCurveTo(x+11*s,y-13*s,x+15*s,y-1*s,x,y+11*s);g.closePath();g.fill();g.restore();}
function arrowIcon(x,y,r,col){g.save();g.strokeStyle=col;g.lineWidth=2.6;g.lineCap='round';g.lineJoin='round';g.beginPath();g.arc(x,y,r,0,2*Math.PI);g.stroke();g.beginPath();g.moveTo(x,y+r*.44);g.lineTo(x,y-r*.40);g.moveTo(x-r*.34,y-r*.04);g.lineTo(x,y-r*.46);g.lineTo(x+r*.34,y-r*.04);g.stroke();g.restore();}
function runs(list,x,y,n){g.save();g.textAlign='left';g.textBaseline='middle';g.lineJoin='round';g.strokeStyle='#061321';g.lineWidth=3.4;let cx=x;for(const r of list){const s=r[0],f=r[1],b=r[2]||false;g.font=`${b?'700':'500'} ${n}px ${b?'Arial':'Melange, Arial'}`;g.strokeText(s,cx,y);g.fillStyle=f;g.fillText(s,cx,y);cx+=g.measureText(s).width}g.restore()}
function cBadge(x,y,r,kind){
 const warm=kind==='heart';
 const a=warm?'rgba(255,120,145,.26)':'rgba(80,210,240,.24)',b=warm?'rgba(255,150,172,.62)':'rgba(136,236,252,.60)';
 g.save();const rg=g.createRadialGradient(x-r*.4,y-r*.5,r*.15,x,y,r*1.12);
 rg.addColorStop(0,warm?'rgba(255,175,190,.34)':'rgba(150,240,255,.32)');rg.addColorStop(1,'rgba(7,22,32,.62)');
 g.beginPath();g.arc(x,y,r,0,6.2832);g.fillStyle=rg;g.fill();
 g.shadowColor=warm?'rgba(255,120,145,.35)':'rgba(120,225,250,.35)';g.shadowBlur=14;
 g.lineWidth=1.7;g.strokeStyle=b;g.stroke();g.restore();
 if(warm){heartIcon(x,y+1,r*.56,'#ffa7b4')}else{bubbleIcon(x,y-1,r*.56,'#c8f6ff')}
}
function ctext(s,y,n,fill,al,bold=false,ls=0){g.save();g.globalAlpha*=al;g.textAlign='center';g.textBaseline='middle';g.font=`${bold?'700':'500'} ${n}px ${bold?'Arial':'Melange, Arial'}`;if(ls&&'letterSpacing' in g)g.letterSpacing=ls+'px';g.shadowColor='rgba(3,10,16,.86)';g.shadowBlur=16;g.shadowOffsetY=2;g.fillStyle=fill;g.fillText(s,360,y);if(ls&&'letterSpacing' in g)g.letterSpacing='0px';g.restore()}
function closeBlock(t){
 const s1=soft((t-S.comment-.02)/.52),s2=soft((t-S.like-.02)/.52),s3=soft((t-S.link-.02)/.56);
 if(s1<=0)return;
 const sc=g.createRadialGradient(360,706,12,360,706,430);
 sc.addColorStop(0,'rgba(4,12,20,.36)');sc.addColorStop(.60,'rgba(4,12,20,.17)');sc.addColorStop(1,'rgba(4,12,20,0)');
 g.save();g.globalAlpha*=s1*.95;g.fillStyle=sc;g.fillRect(0,300,W,760);g.restore();
 const rise=v=>14*(1-v);
 if(s1>0){g.save();g.translate(0,rise(s1));ctext('Comenta de qual bairro você é',665,32,'rgba(244,252,255,.97)',s1);g.restore();}
 if(s2>0){g.save();g.translate(0,rise(s2));
  ctext('Deixa o like pra mais gente',731,32,'rgba(244,252,255,.97)',s2);
  ctext('da região receber o aviso',771,32,'rgba(244,252,255,.97)',s2);g.restore();}
 const dv=soft((t-S.link-.10)/.60);
 if(dv>0){g.save();g.globalAlpha*=dv;const w=110*dv;
  const dg=g.createLinearGradient(360-w,0,360+w,0);dg.addColorStop(0,'rgba(255,221,97,0)');dg.addColorStop(.5,'rgba(255,221,97,.78)');dg.addColorStop(1,'rgba(255,221,97,0)');
  g.fillStyle=dg;g.fillRect(360-w,817,2*w,1.8);g.restore();}
 if(s3>0){const gl=.72+.28*Math.sin((t-S.link)*1.9);
  g.save();g.translate(0,rise(s3));
  g.save();g.shadowColor=`rgba(255,205,70,${.34*gl})`;g.shadowBlur=22;
  ctext('RADAR ATUALIZADO NO LINK DA BIO',867,24,'#ffdd61',s3,true,2.4);g.restore();
  g.restore();}
}
function outro(t){
 const u=Math.max(0,t-S.out);
 radarEnd(t);
 const fl=Math.exp(-Math.pow((t-(S.comment-.55))/.10,2))+.8*Math.exp(-Math.pow((t-(S.link-.50))/.09,2));
 if(fl>.01){g.save();g.globalCompositeOperation='lighter';g.fillStyle=`rgba(150,190,215,${.15*Math.min(1,fl)})`;g.fillRect(0,0,W,H);g.restore();}
 stormRain(t,.38);
 const top=g.createLinearGradient(0,0,0,H*.50);top.addColorStop(0,'rgba(5,12,20,.86)');top.addColorStop(.62,'rgba(5,12,20,.34)');top.addColorStop(1,'rgba(5,12,20,0)');g.fillStyle=top;g.fillRect(0,0,W,H*.50);
 const bot=g.createLinearGradient(0,H*.46,0,H);bot.addColorStop(0,'rgba(5,12,20,.10)');bot.addColorStop(.42,'rgba(5,12,20,.70)');bot.addColorStop(1,'rgba(5,12,20,.92)');g.fillStyle=bot;g.fillRect(0,H*.46,W,H*.54);
 const v=soft((t-S.out)/.34);g.save();g.globalAlpha=v;
 brand(300);
 const hk=soft((t-S.hook+.02)/.40);
 if(hk>0){g.save();g.globalAlpha*=hk;g.translate(0,16*(1-hk));
  word('JÁ ESTÁ VENTANDO',360,404,46,white);word('AÍ NA SUA RUA?',360,464,46,aqua);g.restore();}
 closeBlock(t);
 g.restore();
}
function animate(t){
 if(t>=S.tip&&!endShot)makeEndShot();
 if(t<S.tip){sceneMap(t);title(t);risks(t);
  phased(t,-.5,S.tip+.02,()=>word('SEXTA-FEIRA, 01 DE JANEIRO',360,113,18,'#e0f0f0',true),.42,.48,5);
  phased(t,-.1,S.tip+.02,()=>pill('INMET  /  AVISO AMARELO',178,18),.43,.48,8);
  if(t>S.tip-.42){g.fillStyle=`rgba(11,21,31,${soft((t-(S.tip-.42))/.38)*.86})`;g.fillRect(0,0,W,H);}
 }else if(t<S.out){orient(t);if(t<S.tip+.30){g.fillStyle=`rgba(11,21,31,${(1-soft((t-S.tip)/.32))*.64})`;g.fillRect(0,0,W,H);}}
 else{outro(t)}
}

const clip=null,mediaReady=Promise.resolve();
window.render=async t=>{await ready;await mediaReady;animate(t)};
window.record=async()=>{
 await ready;await mediaReady;
 const aud=new Audio('assets/voice.wav'); const ac=new AudioContext();await ac.resume(); const src=ac.createMediaElementSource(aud),dest=ac.createMediaStreamDestination();src.connect(dest);
 const stream=c.captureStream(30);dest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
 const chunks=[];const r=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp9,opus',videoBitsPerSecond:6800000,audioBitsPerSecond:112000});
 const done=new Promise((res,rej)=>{r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};r.onerror=rej;r.onstop=async()=>{try{const b=new Blob(chunks,{type:'video/webm'});const x=await fetch('/capture',{method:'POST',body:b});if(!x.ok)throw Error('Export failed');res({size:b.size,secs:stage.duration})}catch(e){rej(e)}}});
 animate(0);r.start();await aud.play();if(clip)clip.v.play().catch(()=>{});const start=performance.now();
 await new Promise(resolve=>{function loop(now){const t=Math.max(0,(now-start)/1000);if(t>=stage.duration){resolve();return}animate(t);requestAnimationFrame(loop)}requestAnimationFrame(loop)});
 aud.pause();if(clip)clip.v.pause();r.stop();return await done;
};
// Every encoded frame is generated at a fixed 1/60s interval, never from real-time wall clock.
window.recordFixed=async(from=0,to=0)=>{
 await ready;await mediaReady;
 const fps=60, cfg={codec:'vp8',width:c.width,height:c.height,bitrate:8000000,framerate:fps,latencyMode:'realtime'};
 if(!(await VideoEncoder.isConfigSupported(cfg)).supported)throw Error('Fixed-rate VP8 export unavailable');
 const chunks=[];let problem=null;
 const e=new VideoEncoder({output(k){const b=new Uint8Array(k.byteLength);k.copyTo(b);chunks.push([k.timestamp,b]);},error(err){problem=err}});e.configure(cfg);
 if(!radar.available||radar.preview||radar.labels.some(t=>!t.startsWith('31/12')))throw Error('Radar real do dia não confirmado');
 const count=(to||Math.round(stage.duration*fps))-from;
 for(let j=0;j<count;j++){
  if(problem)throw problem;
  const sec=(j+from)/fps;
  if(clip && sec>=stage.impacts+1.4 && sec<stage.tip){
   const v=clip.v, desired=Math.min(Math.max(0,v.duration-.08),(clip.start??0)+sec-stage.impacts-1.4);
   if(Math.abs(v.currentTime-desired)>.012)await new Promise(resolve=>{const end=()=>{clearTimeout(timer);v.removeEventListener('seeked',end);resolve()};const timer=setTimeout(end,230);v.addEventListener('seeked',end,{once:true});v.currentTime=desired});
  }
  animate(sec);const f=new VideoFrame(c,{timestamp:Math.round(j*1e6/fps),duration:Math.round(1e6/fps)});e.encode(f,{keyFrame:j%120===0});f.close();
  while(e.encodeQueueSize>12){if(problem)throw problem;await new Promise(r=>setTimeout(r,4))}
 }
 await e.flush();e.close();if(chunks.length!==count)throw Error(`Expected ${count} frames, got ${chunks.length}`);
 const head=new Uint8Array(32),vd=new DataView(head.buffer);head.set(new TextEncoder().encode('DKIF'));vd.setUint16(6,32,true);head.set(new TextEncoder().encode('VP80'),8);vd.setUint16(12,W,true);vd.setUint16(14,H,true);vd.setUint32(16,fps,true);vd.setUint32(20,1,true);vd.setUint32(24,chunks.length,true);
 const parts=[head];chunks.sort((a,b)=>a[0]-b[0]);chunks.forEach(([ts,b],i)=>{const h=new Uint8Array(12),v=new DataView(h.buffer);v.setUint32(0,b.length,true);v.setBigUint64(4,BigInt(i),true);parts.push(h,b)});
 const r=await fetch('/capture-fixed-'+from,{method:'POST',body:new Blob(parts)});if(!r.ok)throw Error('Fixed-rate capture failed');
 return {frames:chunks.length,fps,duration:count/fps};
};
window.mixFixed=async()=>{
 const rate=48000,seconds=stage.duration,oc=new OfflineAudioContext(2,Math.ceil(seconds*rate),rate);
 const voice=oc.createBufferSource();voice.buffer=await oc.decodeAudioData(await (await fetch('assets/voice.wav')).arrayBuffer());
 const voiceG=oc.createGain();voiceG.gain.value=.90;voice.connect(voiceG);voiceG.connect(oc.destination);voice.start(.05);
 let sd=1738;const rand=()=>{sd=(sd*1664525+1013904223)>>>0;return sd/4294967296*2-1};
 function whoosh(t,span,vol,from,to){const b=oc.createBuffer(1,Math.ceil(rate*span),rate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=rand();const s=oc.createBufferSource();s.buffer=b;const f=oc.createBiquadFilter();f.type='bandpass';f.Q.value=.73;f.frequency.setValueAtTime(from,t);f.frequency.exponentialRampToValueAtTime(to,t+span);const g=oc.createGain();g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(vol,t+span*.36);g.gain.exponentialRampToValueAtTime(.0001,t+span);s.connect(f);f.connect(g);g.connect(oc.destination);s.start(t);s.stop(t+span);}
 function tick(t,hz,vol=.083){const osc=oc.createOscillator(),g=oc.createGain();osc.type='sine';osc.frequency.setValueAtTime(hz,t);osc.frequency.exponentialRampToValueAtTime(hz*.52,t+.079);g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(vol,t+.010);g.gain.exponentialRampToValueAtTime(.0001,t+.15);osc.connect(g);g.connect(oc.destination);osc.start(t);osc.stop(t+.16)}
 function alert(t){for(const [i,vol] of [[0,.092],[1,.081]]){const at=t+i*.31,osc=oc.createOscillator(),g=oc.createGain();osc.type='triangle';osc.frequency.setValueAtTime(510,at);osc.frequency.exponentialRampToValueAtTime(870,at+.125);osc.frequency.exponentialRampToValueAtTime(550,at+.25);g.gain.setValueAtTime(.0001,at);g.gain.linearRampToValueAtTime(vol,at+.055);g.gain.exponentialRampToValueAtTime(.0001,at+.26);osc.connect(g);g.connect(oc.destination);osc.start(at);osc.stop(at+.27)}}
 tick(.08,520,.042);
 
 whoosh(8.95,.31,.11,330,1850);tick(14.30,428,.036);tick(15.15,503,.032);tick(16.00,610,.029);
 whoosh(18.02,.38,.11,340,2800);tick(18.34,324,.05);
 whoosh(23.42,.34,.10,320,2400);tick(25.55,540,.034);tick(27.30,600,.034);tick(30.35,660,.036);
 // Original two-note pedal and soft spectral movement; no external track or samples.
 function tensionBed(){const b=oc.createBuffer(2,Math.ceil(rate*seconds),rate);let sum=0;for(let ch=0;ch<2;ch++){const z=b.getChannelData(ch);const ph=(ch-.5)*.21;for(let n=0;n<z.length;n++){const t=n/rate,A=Math.min(1,t/.34,Math.max(0,(seconds-t)/.44));const osc=(f,p=0)=>Math.sin(2*Math.PI*f*t+p);const pulse=.72+.20*osc(.54,ph);const wobble=.31+.16*osc(.19);z[n]=A*(.012*osc(133.5,ph)*pulse+.0068*osc(200.25,-ph)*wobble+.0032*osc(267.22,.28*osc(.21))+.0025*osc(401.1)*pulse);sum+=z[n]*z[n];}}const src=oc.createBufferSource();src.buffer=b;src.connect(oc.destination);src.start(0);return Math.sqrt(sum/(2*b.length));}
 const bedRms=tests.originalBed?tensionBed():0;
 function rainfall(t,dur){const n=Math.ceil(rate*dur),b=oc.createBuffer(2,n,rate);for(let ch=0;ch<2;ch++){const a=b.getChannelData(ch);let slow=0,fast=0,patter=0;for(let i=0;i<n;i++){const x=rand();slow=.985*slow+.015*x;fast=.62*fast+.38*x;if(x>.996)patter=.12+.2*rand();patter*=.984;a[i]=.61*fast+.38*slow+x*patter*2.2}}
  const s=oc.createBufferSource();s.buffer=b;const f=oc.createBiquadFilter();f.type='bandpass';f.Q.value=.38;f.frequency.value=1550;const g=oc.createGain();g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(.17,t+.8);g.gain.setValueAtTime(.17,t+dur-.62);g.gain.exponentialRampToValueAtTime(.0001,t+dur);s.connect(f);f.connect(g);g.connect(oc.destination);s.start(t)}
 rainfall(2.36,15.90);
 const b=await oc.startRendering(),wav=new ArrayBuffer(44+b.length*4),v=new DataView(wav);
 const str=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i));};
 str(0,'RIFF');v.setUint32(4,wav.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,b.length*4,true);
 const l=b.getChannelData(0),r=b.getChannelData(1);let peak=0;for(let i=0;i<b.length;i++)peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));const scale=peak>.97?.97/peak:1;
 for(let i=0;i<b.length;i++){v.setInt16(44+i*4,Math.round(32767*l[i]*scale),true);v.setInt16(46+i*4,Math.round(32767*r[i]*scale),true)}
 const resp=await fetch('/mix-fixed',{method:'POST',body:new Blob([wav])});if(!resp.ok)throw Error('Fixed-rate sound export failed');return {seconds,peak,bedRms};
};
