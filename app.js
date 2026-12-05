(function(){
'use strict';
var $ = function(s){return document.querySelector(s);};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
var PLANES=['Citas','Amigos','Familia'];
var S={places:[],loaded:false,timedOut:false,tab:'mapa',fTipos:[],fEstados:[],fPlanes:[],q:'',ciudad:null,clase:null,sel:null,mode:'peek',me:null,sort:'nombre',sat:true};
var sheet=$('#sheet');

/* Datos: los sitios vienen de data/places.json; lo que cambias tú (nota, plan, visitado...) se guarda en este dispositivo. */
var KEY='mis-sitios.v1', seed=[], edits={};
try{edits=JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch(e){edits={};}
function merge(){S.places=seed.map(function(d){return Object.assign({},d,edits[d.id]||{});});}
function persist(){try{localStorage.setItem(KEY,JSON.stringify(edits));}catch(e){toast('No se pudo guardar en este dispositivo.');}}
var toastT=null;
function toast(m){var t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(function(){t.classList.remove('show');},2600);}
function save(id,patch){
  edits[id]=Object.assign(edits[id]||{},patch); persist(); merge();
  refresh(false); if(S.sel===id){var ae=document.activeElement;if(!(ae&&sheet.contains(ae)&&(ae.tagName==='TEXTAREA'||ae.tagName==='INPUT'))){renderSheet();}}
  return Promise.resolve();
}
/* Filtros combinables: dentro de un grupo vale cualquiera de los marcados; entre grupos tienen que cumplirse todos. */
function anyOf(sel,list){return !sel.length||list.some(function(x){return sel.indexOf(x)>=0;});}
function norm(t){return String(t==null?'':t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');}
function matchQ(p){
  var q=norm(S.q).trim(); if(!q){return true;}
  var hay=norm([p.nombre,p.barrio,p.direccion,p.ciudad,(p.tipos||[]).join(' '),(p.planes||[]).join(' '),p.nota,p.plato,p.motivo].join(' '));
  return q.split(/\s+/).every(function(w){return hay.indexOf(w)>=0;});
}
function visible(){
  return S.places.filter(function(p){
    return anyOf(S.fTipos,p.tipos||[]) && anyOf(S.fPlanes,p.planes||[]) && anyOf(S.fEstados,[p.visitado?'visitado':'pendiente'])
      && (!S.ciudad||p.ciudad===S.ciudad) && (!S.clase||(p.clase||'restaurante')===S.clase) && matchQ(p);
  });
}
function clearFilters(){S.fTipos=[];S.fEstados=[];S.fPlanes=[];S.q='';S.ciudad=null;S.clase=null;var q=document.getElementById('q');if(q){q.value='';}refresh(true);}
function toggleIn(arr,v){var i=arr.indexOf(v);if(i>=0){arr.splice(i,1);}else{arr.push(v);}}
function byId(id){for(var i=0;i<S.places.length;i++){if(S.places[i].id===id){return S.places[i];}}return null;}
function photoUrl(p){return (typeof p.foto==='string'&&/^fotos\/[A-Za-z0-9._-]+$/.test(p.foto))?p.foto:null;}
function initial(p){return (p.nombre||'?').trim().charAt(0).toUpperCase();}
function fmt(n){return String(n).replace('.',',');}
function setBg(el,p){var u=photoUrl(p);if(u){el.style.backgroundImage='url("'+u+'")';return true;}return false;}


/* Distancia y ubicación en tiempo real */
function dkm(a,b,c,d){var R=6371,r=Math.PI/180,x=(c-a)*r,y=(d-b)*r,h=Math.sin(x/2)*Math.sin(x/2)+Math.cos(a*r)*Math.cos(c*r)*Math.sin(y/2)*Math.sin(y/2);return 2*R*Math.asin(Math.sqrt(h));}
function distOf(p){return S.me?dkm(S.me.lat,S.me.lon,p.lat,p.lon):null;}
function distTxt(p){var k=distOf(p);if(k==null){return '';}return k<1?'a '+Math.round(k*1000/10)*10+' m':'a '+fmt(k.toFixed(1))+' km';}

/* Mapa real: satélite con nombres de calles, o calles */
var map=L.map('map',{zoomControl:false,attributionControl:true,tap:true}).setView([40.43,-3.69],12);
var calles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© colaboradores de OpenStreetMap'});
var sat=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Imágenes © Esri, Maxar, Earthstar Geographics'});
var nombres=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'© Esri'});
function setBase(isSat){
  S.sat=isSat;
  [calles,sat,nombres].forEach(function(l){if(map.hasLayer(l)){map.removeLayer(l);}});
  if(isSat){sat.addTo(map);nombres.addTo(map);}else{calles.addTo(map);}
  $('#zlayer').setAttribute('aria-pressed',isSat?'true':'false');
  try{localStorage.setItem('mis-sitios.base',isSat?'sat':'calles');}catch(e){}
}
var pref=null; try{pref=localStorage.getItem('mis-sitios.base');}catch(e){}
setBase(pref!=='calles');
$('#zlayer').addEventListener('click',function(){setBase(!S.sat);});

var cluster=L.markerClusterGroup({maxClusterRadius:46,showCoverageOnHover:false,spiderfyOnMaxZoom:true,zoomToBoundsOnClick:true,
  iconCreateFunction:function(c){return L.divIcon({className:'mkw',html:'<div class="cl">'+c.getChildCount()+'</div>',iconSize:[46,46],iconAnchor:[23,23]});}});
map.addLayer(cluster);
var markers={};
function markerHtml(p){
  var s='<div class="mk'+(p.visitado?' done':'')+(p.id===S.sel?' sel':'')+'"><span class="mk-photo'+(photoUrl(p)?'':' empty')+'"'+(photoUrl(p)?' style="background-image:url(\''+esc(photoUrl(p))+'\')"':'')+'>'+(photoUrl(p)?'':esc(initial(p)))+'</span>';
  if(typeof p.valoracion==='number'){s+='<span class="mk-note">'+esc(fmt(p.valoracion))+'</span>';}
  if(p.visitado){s+='<span class="mk-ok">✓</span>';}
  return s+'<span class="mk-name">'+esc(p.nombre)+'</span></div>';
}
function renderMarkers(){
  cluster.clearLayers(); markers={};
  var arr=visible().map(function(p){
    var m=L.marker([p.lat,p.lon],{icon:L.divIcon({className:'mkw',html:markerHtml(p),iconSize:[52,52],iconAnchor:[26,60]}),title:p.nombre,keyboard:true,riseOnHover:true});
    m.on('click',function(){if(S.sel===p.id&&S.mode==='peek'&&sheet.classList.contains('open')){S.mode='full';renderSheet();focusOn(p,false);}else{openSheet(p.id,'peek');}});
    markers[p.id]=m; return m;
  });
  cluster.addLayers(arr);
}
var sedesLayer=L.layerGroup().addTo(map);
function refreshSel(){
  renderMarkers(); sedesLayer.clearLayers();
  var p=byId(S.sel); if(!p||!p.otras){return;}
  p.otras.forEach(function(o){
    L.marker([o.lat,o.lon],{icon:L.divIcon({className:'mkw',html:'<div class="sede" title="'+esc(o.nombre)+'"></div>',iconSize:[22,22],iconAnchor:[11,11]}),title:o.nombre})
      .on('click',function(){toast('Otra sede: '+o.nombre+' · '+o.direccion);}).addTo(sedesLayer);
  });
}
function labelsByZoom(){$('#map').classList.toggle('labels-on',map.getZoom()>=15);}
map.on('zoomend',labelsByZoom); labelsByZoom();
function sheetH(){return sheet.classList.contains('open')&&window.innerWidth<720?sheet.offsetHeight:0;}
function focusOn(p,zoomIn){
  var z=zoomIn===false?map.getZoom():Math.max(map.getZoom(),16), pt=map.project([p.lat,p.lon],z);
  pt.y+=sheetH()/2; map.setView(map.unproject(pt,z),z,{animate:true});
}
function fit(list){
  if(!list.length){map.setView([40.43,-3.69],12);return;}
  var b=L.latLngBounds(list.map(function(p){return [p.lat,p.lon];}));
  map.fitBounds(b,{paddingTopLeft:[40,60],paddingBottomRight:[40,60],maxZoom:15});
}
var lastRand=null;
$('#zrand').addEventListener('click',function(){
  var vis=visible(); if(!vis.length){toast('No hay sitios con estos filtros.');return;}
  var pool=vis.filter(function(p){return !p.visitado;}); if(!pool.length){pool=vis;}
  if(S.me){pool=pool.slice().sort(function(a,b){return distOf(a)-distOf(b);}).slice(0,5);}
  if(pool.length>1&&lastRand){pool=pool.filter(function(p){return p.id!==lastRand;});}
  var p=pool[Math.floor(Math.random()*pool.length)]; lastRand=p.id;
  if(S.tab!=='mapa'){setTab('mapa');}
  openSheet(p.id,'peek'); toast('¿Qué tal '+p.nombre+'?');
});
$('#zfit').addEventListener('click',function(){fit(visible());});
window.addEventListener('resize',function(){map.invalidateSize();});

/* Mi ubicación en tiempo real */
var meMarker=null, meCircle=null, watchId=null, firstFix=false;
function stopWatch(){if(watchId!=null){navigator.geolocation.clearWatch(watchId);watchId=null;}}
function locate(){
  if(!navigator.geolocation){toast('Este navegador no permite la ubicación.');return;}
  if(watchId!=null&&S.me){map.setView([S.me.lat,S.me.lon],Math.max(map.getZoom(),16),{animate:true});return;}
  $('#zme').setAttribute('aria-pressed','true'); firstFix=true;
  watchId=navigator.geolocation.watchPosition(function(pos){
    S.me={lat:pos.coords.latitude,lon:pos.coords.longitude};
    var ll=[S.me.lat,S.me.lon];
    if(!meMarker){
      meMarker=L.marker(ll,{icon:L.divIcon({className:'mkw',html:'<div class="me-dot"></div>',iconSize:[18,18],iconAnchor:[9,9]}),interactive:false,keyboard:false,zIndexOffset:-500}).addTo(map);
      meCircle=L.circle(ll,{radius:pos.coords.accuracy,stroke:false,fillColor:'#2F7BFF',fillOpacity:.12,interactive:false}).addTo(map);
    } else {meMarker.setLatLng(ll);meCircle.setLatLng(ll).setRadius(pos.coords.accuracy);}
    if(firstFix){firstFix=false;map.setView(ll,Math.max(map.getZoom(),15),{animate:true});}
    if(S.tab==='lista'){renderList();}
    if(S.sel){var ae=document.activeElement;if(!(ae&&sheet.contains(ae)&&(ae.tagName==='TEXTAREA'||ae.tagName==='INPUT'))){renderSheet();}}
  },function(err){
    stopWatch(); $('#zme').setAttribute('aria-pressed','false');
    toast(err&&err.code===1?'Has bloqueado la ubicación. Actívala en los ajustes del navegador.':'No se pudo obtener tu ubicación.');
  },{enableHighAccuracy:true,maximumAge:5000,timeout:20000});
}
$('#zme').addEventListener('click',locate);
/* Filtros */
function chip(label,pressed,onClick){
  var b=document.createElement('button'); b.type='button'; b.className='chip'; b.textContent=label; b.setAttribute('aria-pressed',pressed?'true':'false');
  b.addEventListener('click',onClick); return b;
}
function renderFilters(){
  var counts={}; S.places.forEach(function(p){(p.tipos||[]).forEach(function(t){counts[t]=(counts[t]||0)+1;});});
  var tipos=Object.keys(counts).sort(function(a,b){return counts[b]-counts[a]||a.localeCompare(b,'es');});
  var r1=$('#rowTipo'); r1.textContent='';
  r1.appendChild(chip('Todos',!S.fTipos.length,function(){S.fTipos=[];refresh(true);}));
  tipos.forEach(function(t){r1.appendChild(chip(t+' '+counts[t],S.fTipos.indexOf(t)>=0,function(){toggleIn(S.fTipos,t);refresh(true);}));});
  var planes=PLANES.slice(); S.places.forEach(function(p){(p.planes||[]).forEach(function(x){if(planes.indexOf(x)<0){planes.push(x);}});});
  var r2=$('#rowPlan'); r2.textContent='';
  r2.appendChild(chip('Pendientes',S.fEstados.indexOf('pendiente')>=0,function(){S.fEstados=(S.fEstados.indexOf('pendiente')>=0?[]:['pendiente']);refresh(true);}));
  r2.appendChild(chip('Visitados',S.fEstados.indexOf('visitado')>=0,function(){S.fEstados=(S.fEstados.indexOf('visitado')>=0?[]:['visitado']);refresh(true);}));
  var sep=document.createElement('span'); sep.className='sep'; r2.appendChild(sep);
  planes.forEach(function(x){r2.appendChild(chip(x,S.fPlanes.indexOf(x)>=0,function(){toggleIn(S.fPlanes,x);refresh(true);}));});
  var r3=$('#rowExtra'); r3.textContent='';
  var ciudades=[],clases=[]; S.places.forEach(function(p){if(p.ciudad&&ciudades.indexOf(p.ciudad)<0){ciudades.push(p.ciudad);}var c=p.clase||'restaurante';if(clases.indexOf(c)<0){clases.push(c);}});
  var CL={restaurante:'Restaurantes',visita:'Qué ver',pueblo:'Pueblos'};
  if(clases.length>1){clases.forEach(function(c){r3.appendChild(chip(CL[c]||c,S.clase===c,function(){S.clase=(S.clase===c?null:c);refresh(true);}));});}
  if(ciudades.length>1){if(r3.children.length){var sp=document.createElement('span');sp.className='sep';r3.appendChild(sp);}ciudades.sort().forEach(function(c){r3.appendChild(chip(c,S.ciudad===c,function(){S.ciudad=(S.ciudad===c?null:c);refresh(true);}));});}
  r3.hidden=!r3.children.length;
}


/* Lista */
function renderList(){
  var bar=$('#listbar'); bar.textContent='';
  bar.appendChild(chip('A–Z',S.sort==='nombre',function(){S.sort='nombre';renderList();}));
  bar.appendChild(chip('Mejor nota',S.sort==='nota',function(){S.sort='nota';renderList();}));
  bar.appendChild(chip('Más cerca de mí',S.sort==='cerca',function(){
    if(!S.me){toast('Primero pulsa el botón de ubicación del mapa.');locate();S.sort='cerca';return;}
    S.sort='cerca';renderList();}));
  var ex=document.createElement('button');ex.type='button';ex.className='chip';ex.textContent='Copia de seguridad';
  ex.addEventListener('click',function(){
    var blob=new Blob([JSON.stringify(edits,null,1)],{type:'application/json'}), a=document.createElement('a');
    a.href=URL.createObjectURL(blob); a.download='mis-sitios-copia.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){URL.revokeObjectURL(a.href);},2000);
  });
  bar.appendChild(ex);
  var im=document.createElement('button');im.type='button';im.className='chip';im.textContent='Restaurar copia';
  im.addEventListener('click',function(){var f=document.createElement('input');f.type='file';f.accept='application/json';f.addEventListener('change',function(){
    var r=new FileReader(); r.onload=function(){try{var o=JSON.parse(r.result);if(!o||typeof o!=='object'||Array.isArray(o)){throw 0;}edits=o;persist();merge();refresh(false);toast('Copia restaurada.');}catch(e){toast('Ese archivo no es una copia válida.');}};
    if(f.files[0]){r.readAsText(f.files[0]);}});f.click();});
  bar.appendChild(im);
  var l=$('#list'); l.textContent='';
  var arr=visible().slice();
  function sc(p){return typeof p.valoracion==='number'?p.valoracion:-1;}
  if(S.sort==='cerca'&&S.me){arr.sort(function(a,b){return distOf(a)-distOf(b);});}
  else if(S.sort==='nota'){arr.sort(function(a,b){return sc(b)-sc(a)||(b.rating||0)-(a.rating||0)||a.nombre.localeCompare(b.nombre,'es');});}else{arr.sort(function(a,b){return a.nombre.localeCompare(b.nombre,'es');});}
  arr.forEach(function(p){
    var c=document.createElement('button'); c.type='button'; c.className='card'+(p.visitado?' done':'');
    var th=document.createElement('span'); th.className='thumb'; th.setAttribute('aria-hidden','true');
    if(!setBg(th,p)){th.textContent=initial(p);}
    c.appendChild(th);
    var rate=typeof p.valoracion==='number'?fmt(p.valoracion)+'/10':(typeof p.rating==='number'?'★ '+fmt(p.rating.toFixed(1)):'');
    var meta=[(p.barrio||''),(p.tipos||[]).join(', ')].filter(Boolean).join(' · ');
    c.insertAdjacentHTML('beforeend','<span class="cname">'+esc(p.nombre)+'</span><span class="rate">'+esc(rate)+'</span><span class="meta">'+esc(meta)+(S.me?' · <span class="dist">'+esc(distTxt(p))+'</span>':'')+'</span>');
    c.addEventListener('click',function(){openSheet(p.id,'full');});
    l.appendChild(c);
  });
}
/* Ficha: resumen (peek) y detalle (full) */
function mapsSearch(p){return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.nombre+' '+(p.direccion||''))+(p.placeId?'&query_place_id='+encodeURIComponent(p.placeId):'');}
function mapsRoute(p){return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(p.lat+','+p.lon)+(p.placeId?'&destination_place_id='+encodeURIComponent(p.placeId):'');}
var sheetKey='';
function renderSheet(){
  var p=byId(S.sel); if(!p){sheet.classList.remove('open');sheetKey='';return;}
  var key=p.id+'|'+S.mode, keepTop=(key===sheetKey)?sheet.scrollTop:0; sheetKey=key;
  var h='', has=typeof p.valoracion==='number';
  var links='<a class="btn primary" href="'+esc(mapsSearch(p))+'" target="_blank" rel="noopener">Abrir en Google Maps</a>';
  if(S.mode==='peek'){
    var sub=[(p.barrio||''),(p.tipos||[]).join(', ')].filter(Boolean).join(' · ');
    var line=[]; if(has){line.push('Mi nota '+fmt(p.valoracion)+'/10');} if(typeof p.rating==='number'){line.push('★ '+fmt(p.rating.toFixed(1))+' Google');} if(p.visitado){line.push('Visitado');} if(S.me){line.push(distTxt(p));}
    h+='<div class="peek"><button type="button" class="pk-main" data-a="expand"><span class="pk-ph" id="pkph"></span><span class="pk-txt"><b>'+esc(p.nombre)+'</b><span>'+esc(sub)+'</span><span>'+esc(line.join(' · '))+'</span></span></button><button type="button" class="x" data-a="close" aria-label="Cerrar">×</button></div>';
    h+='<div class="row">'+links.replace('Abrir en Google Maps','Abrir en Maps')+'<button type="button" class="btn" data-a="expand">Detalles</button></div>';
    sheet.innerHTML=h;
    var ph=$('#pkph'); if(!setBg(ph,p)){ph.textContent=initial(p);}
    return;
  }
  var hero='<div class="hero'+(photoUrl(p)?'':' nophoto')+'" id="hero">';
  hero+=photoUrl(p)?'':'<span><big>'+esc(initial(p))+'</big><small>Sin foto todavía. Pásame una en el chat y la pongo aquí.</small></span>';
  hero+='</div>';
  h+=hero;
  h+='<div class="sh-head"><div><h2>'+esc(p.nombre)+'</h2><p class="sub">'+esc([p.direccion,p.barrio].filter(Boolean).join(' · '))+'</p></div><button type="button" class="x" data-a="close" aria-label="Cerrar">×</button></div>';
  h+='<div class="tags">'+(p.tipos||[]).map(function(t){return '<span class="tag">'+esc(t)+'</span>';}).join('')+'</div>';
  var facts=[]; if(typeof p.rating==='number'){facts.push('<b>★ '+esc(fmt(p.rating.toFixed(1)))+'</b> en Google');} if(p.precio){facts.push(esc('€'.repeat(p.precio)));} if(p.cierra){facts.push(esc(p.cierra));} if(S.me){facts.push('<span class="dist">'+esc(distTxt(p))+'</span>');}
  if(facts.length){h+='<p class="facts">'+facts.join(' · ')+'</p>';}
  h+='<div class="row">'+links+'<button type="button" class="btn" data-a="onmap">Ver en el mapa</button><button type="button" class="btn" data-a="share">Compartir</button></div>';
  h+='<div class="row"><button type="button" class="btn '+(p.visitado?'done':'')+'" data-a="visit">'+(p.visitado?'✓ Visitado':'Marcar como visitado')+'</button></div>';
  h+='<div class="field"><div class="lab-row"><label class="lab" for="n10">Mi nota</label><span class="n10v" id="n10v">'+(has?esc(fmt(p.valoracion))+' / 10':'Sin nota')+'</span></div><input type="range" id="n10" min="0" max="10" step="0.5" value="'+(has?p.valoracion:7)+'" class="'+(has?'':'unset')+'" aria-label="Mi nota sobre 10">'+(has?'<button type="button" class="link" data-a="clearnote">Quitar nota</button>':'')+'</div>';
  h+='<div class="field"><label class="lab" for="plato">'+(((p.clase||'restaurante')==='restaurante')?'Qué pedir':'Qué hacer')+'</label><input type="text" id="plato" maxlength="120" placeholder="Plato o hamburguesa que pediste o quieres pedir"></div>';
  var pl=PLANES.slice(); (p.planes||[]).forEach(function(x){if(pl.indexOf(x)<0){pl.push(x);}});
  h+='<div class="field"><span class="lab">Plan ideal</span><div class="tags" style="margin-top:0">'+pl.map(function(x){return '<button type="button" class="tag" data-a="plan" data-v="'+esc(x)+'" aria-pressed="'+((p.planes||[]).indexOf(x)>=0)+'">'+esc(x)+'</button>';}).join('')+'</div></div>';
  h+='<div class="field"><label class="lab" for="nota">Apuntes</label><textarea id="nota" placeholder="Lo que quieras recordar: con quién fuiste, qué te gustó, qué no"></textarea></div>';
  if(p.motivo){h+='<div class="field"><span class="lab">Por qué ir</span><p style="margin:0">'+esc(p.motivo)+'</p></div>';}
  if((p.otras||[]).length){
    h+='<div class="field"><span class="lab">Otras sedes</span>';
    p.otras.forEach(function(o,i){
      var dd=S.me?' · <span class="dist">'+esc(distTxt(o))+'</span>':'';
      h+='<div class="sede-row"><div><b>'+esc(o.nombre)+'</b><br><small>'+esc(o.direccion)+dd+'</small></div><div class="row" style="margin:0"><button type="button" class="btn" data-a="sede" data-i="'+i+'">Ver</button><a class="btn" href="'+esc(mapsSearch(o))+'" target="_blank" rel="noopener">Maps</a></div></div>';
    });
    h+='</div>';
  }
  var src=[]; if(p.fuente){src.push('Visto en: '+esc(p.fuente));} if(p.sedes){src.push(esc(p.sedes));}
  if(src.length){h+='<p class="src">'+src.join('<br>')+'</p>';}
  sheet.innerHTML=h;
  var hero2=$('#hero'); setBg(hero2,p);
  $('#nota').value=p.nota||''; $('#plato').value=p.plato||'';
  sheet.scrollTop=keepTop;
}
function openSheet(id,mode){
  S.sel=id; S.mode=mode||'peek'; renderSheet(); sheet.classList.add('open'); refreshSel();
  var p=byId(id);
  if(p&&S.tab==='mapa'){focusOn(p);}
}
function closeSheet(){S.sel=null;sheetKey='';sheet.classList.remove('open');refreshSel();}
sheet.addEventListener('click',function(e){
  var t=e.target.closest('[data-a]'); if(!t){return;}
  var p=byId(S.sel); if(!p){return;}
  var a=t.getAttribute('data-a');
  if(a==='close'){closeSheet();}
  else if(a==='expand'){S.mode='full';renderSheet();if(S.tab==='mapa'){focusOn(p,false);}}
  else if(a==='onmap'){S.mode='peek';if(S.tab!=='mapa'){setTab('mapa');}renderSheet();focusOn(p);}
  else if(a==='share'){
    var url=mapsSearch(p), txt=p.nombre+(p.direccion?' · '+p.direccion:'');
    if(navigator.share){navigator.share({title:p.nombre,text:txt,url:url}).catch(function(){});}
    else if(navigator.clipboard){navigator.clipboard.writeText(txt+' '+url).then(function(){toast('Enlace copiado.');},function(){toast('No se pudo copiar.');});}
    else{toast('Tu navegador no permite compartir.');}
  }
  else if(a==='sede'){var o=(p.otras||[])[Number(t.getAttribute('data-i'))]; if(o){if(S.tab!=='mapa'){S.mode='peek';setTab('mapa');renderSheet();}map.setView([o.lat,o.lon],16,{animate:true});}}
  else if(a==='visit'){save(p.id,p.visitado?{visitado:false,fechaVisita:null}:{visitado:true,fechaVisita:new Date().toISOString().slice(0,10)});}
  else if(a==='clearnote'){save(p.id,{valoracion:null});}
  else if(a==='plan'){
    var v=t.getAttribute('data-v'), cur=(p.planes||[]).slice(), i=cur.indexOf(v);
    if(i>=0){cur.splice(i,1);}else{cur.push(v);}
    save(p.id,{planes:cur});
  }
});
sheet.addEventListener('input',function(e){
  if(e.target.id==='n10'){e.target.classList.remove('unset');$('#n10v').textContent=fmt(e.target.value)+' / 10';}
});
sheet.addEventListener('change',function(e){
  var p=byId(S.sel); if(!p){return;}
  if(e.target.id==='n10'){var n=Number(e.target.value);if(p.valoracion!==n){save(p.id,{valoracion:n});}}
  else if(e.target.id==='nota'){if((p.nota||'')!==e.target.value){save(p.id,{nota:e.target.value});}}
  else if(e.target.id==='plato'){if((p.plato||'')!==e.target.value){save(p.id,{plato:e.target.value});}}
});
document.addEventListener('keydown',function(e){
  if(e.key==='Escape'&&S.sel){if(S.mode==='full'&&S.tab==='mapa'){S.mode='peek';renderSheet();}else{closeSheet();}}
});


/* Buscador */
$('#btnSearch').addEventListener('click',function(){
  var bar=$('#searchbar'); bar.hidden=!bar.hidden;
  $('#btnSearch').setAttribute('aria-pressed',bar.hidden?'false':'true');
  if(!bar.hidden){$('#q').focus();}else if(S.q){S.q='';$('#q').value='';refresh(true);}
});
$('#q').addEventListener('input',function(e){S.q=e.target.value;refresh(true);});
$('#q').addEventListener('keydown',function(e){if(e.key==='Enter'){e.target.blur();}});

/* Pestañas */
function setTab(t){
  S.tab=t;
  $('#mapView').hidden=(t!=='mapa'); $('#listView').hidden=(t!=='lista');
  $('#tabMapa').setAttribute('aria-selected',t==='mapa'); $('#tabLista').setAttribute('aria-selected',t==='lista');
  if(t==='mapa'){map.invalidateSize();renderMarkers();}else{renderList();}
}
$('#tabMapa').addEventListener('click',function(){setTab('mapa');});
$('#tabLista').addEventListener('click',function(){setTab('lista');});
/* Mensajes de estado */
function renderState(){
  var st=$('#state'), vis=visible(), msg=null, btn=null;
  if(!S.loaded){msg=S.timedOut?'No se pueden cargar tus sitios todavía. Comprueba la conexión.':'Cargando tus sitios…';}
  else if(!S.places.length){msg='Todavía no hay sitios. Pásale capturas o nombres a Claude y los añade.';}
  else if(!vis.length){msg='Ningún sitio con estos filtros.';btn=true;}
  if(!msg){st.hidden=true;return;}
  st.hidden=false; st.textContent='';
  var d=document.createElement('div'); var p=document.createElement('div'); p.textContent=msg; d.appendChild(p);
  if(btn){var b=document.createElement('button');b.type='button';b.className='btn';b.textContent='Quitar filtros';b.addEventListener('click',clearFilters);d.appendChild(b);}
  st.appendChild(d);
}


function renderCount(){
  var n=S.places.length, v=S.places.filter(function(p){return p.visitado;}).length;
  $('#count').textContent=S.loaded?(n+(n===1?' sitio':' sitios')+' · '+v+(v===1?' visitado':' visitados')):'Cargando…';
}
function refresh(refit){
  renderFilters(); renderCount(); renderState();
  if(S.sel && !visible().some(function(p){return p.id===S.sel;}) && refit){closeSheet();}
  if(S.tab==='mapa'){renderMarkers();if(refit){fit(visible());}}else{renderList();}
}
document.addEventListener('keydown',function(e){
  if(e.key==='Escape'&&S.sel){if(S.mode==='full'&&S.tab==='mapa'){S.mode='peek';renderSheet();}else{closeSheet();}}
});
var loadT=setTimeout(function(){if(!S.loaded){S.timedOut=true;renderState();}},10000);
refresh(false);
fetch('data/places.json',{cache:'no-cache'}).then(function(r){if(!r.ok){throw new Error(r.status);}return r.json();}).then(function(d){
  seed=d; S.loaded=true; clearTimeout(loadT); merge(); refresh(true);
}).catch(function(e){console.error(e);S.timedOut=true;renderState();});
if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('sw.js').catch(function(){});});}
try{if(navigator.storage&&navigator.storage.persist){navigator.storage.persist();}}catch(e){}
})();
