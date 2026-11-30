/* GÉNÉRÉ par scripts/build-extension.mjs d'après lib/bookmarklet.ts : ne pas modifier à la main (npm run extension). */
(function () {
  var opened = false;
  function jpOpen(u, t) { var w = window.open(u, t); opened = !!w; return w; }
  function run() {
    (function(){
    var A='https://jobpilot-ashy.vercel.app',
    s=String(window.getSelection?window.getSelection():''),
    d=document.querySelector('.jobs-description__content,.jobs-box__html-content,#jobDescriptionText,.jobsearch-JobComponent-description,[data-testid="job-description"],.description__text'),
    one=s.length>=150?s:(d?d.innerText:''),
    m=document.querySelector('main')||document.body,
    L=[].slice.call(m.querySelectorAll('a[href]')).map(function(a){return{t:(a.innerText||'').replace(/\s+/g,' ').trim().slice(0,160),h:a.href}}).filter(function(x){return x.t.length>7&&/^https?:/.test(x.h)}).slice(0,150),
    P={jp:1,url:location.href,title:document.title,one:one.slice(0,30000),page:(m.innerText||'').slice(0,30000),links:L},
    w=jpOpen(A+'/importer','_blank'),n=0,
    iv=setInterval(function(){if(!w||w.closed||++n>80){clearInterval(iv);return}try{w.postMessage(P,A)}catch(e){}},400);
    function R(o){try{w.postMessage(o,A)}catch(e){}}
    function H(x){var q=new DOMParser().parseFromString('<body>'+x,'text/html').body.textContent||'';return /<\/?(p|br|li|ul|div|strong|b)\b/i.test(q)?new DOMParser().parseFromString('<body>'+q,'text/html').body.textContent||'':q}
    function T(h){
    var o=new DOMParser().parseFromString(h,'text/html'),t='';
    [].slice.call(o.querySelectorAll('script[type="application/ld+json"]')).forEach(function(x){
    try{var j=JSON.parse(x.textContent);[].concat(j,j&&j['@graph']||[]).forEach(function(p){if(p&&/JobPosting/.test(p['@type']))t+=(p.title||'')+'\n'+((p.hiringOrganization||{}).name||'')+'\n'+H(p.description||'')+'\n'})}catch(e){}});
    if(t.length<300){[].slice.call(o.querySelectorAll('script,style,nav,header,footer,noscript,svg')).forEach(function(x){x.remove()});t=(o.querySelector('main')||o.body||{}).textContent||''}
    return t.replace(/[ \t ]+/g,' ').replace(/\s*\n\s*/g,'\n').trim().slice(0,12000)}
    window.addEventListener('message',function(e){
    if(e.origin!==A||e.source!==w)return;
    var g=e.data;
    if(g==='jp-ok'){clearInterval(iv);return}
    if(g&&g.jp==='get'&&typeof g.u==='string'){
    var u;try{u=new URL(g.u,location.href)}catch(x){return R({jp:'got',i:g.i,ok:0})}
    if(u.origin!==location.origin||/linkedin\.com$/.test(u.hostname))return R({jp:'got',i:g.i,ok:0,why:'site'});
    fetch(u.href,{credentials:'include'}).then(function(r){if(!r.ok)throw 0;return r.text()}).then(function(h){R({jp:'got',i:g.i,ok:1,t:T(h)})}).catch(function(){R({jp:'got',i:g.i,ok:0})})}
    })
    })();
  }

  function offerButton() {
    var id = 'jobpilot-capture-host';
    if (document.getElementById(id)) return;
    var host = document.createElement('div');
    host.id = id;
    host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;';
    var root = host.attachShadow({ mode: 'open' });
    function el(tag, css, text) {
      var n = document.createElement(tag);
      n.style.cssText = css;
      if (text) n.textContent = text;
      return n;
    }
    var box = el('div', 'font:600 14px/1.35 system-ui,sans-serif;color:#14142b;background:#fff;border:2px solid #14142b;border-radius:14px;padding:12px 14px;max-width:280px;box-shadow:3px 3px 0 #14142b;display:flex;flex-direction:column;gap:8px;');
    var msg = el('div', 'font-weight:500;', "Ton navigateur a bloqué l'ouverture de JobPilot. Un clic ici l'ouvre avec cette page.");
    var go = el('button', 'font:700 15px system-ui,sans-serif;color:#14142b;background:#ffd93d;border:2px solid #14142b;border-radius:999px;min-height:44px;padding:0 18px;cursor:pointer;');
    go.type = 'button';
    go.textContent = 'Ouvrir JobPilot';
    var close = el('button', 'position:absolute;top:-12px;right:-12px;width:28px;height:28px;border-radius:50%;border:2px solid #14142b;background:#fff;color:#14142b;font:700 16px/1 system-ui,sans-serif;cursor:pointer;padding:0;');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Fermer');
    function remove() { host.remove(); }
    go.addEventListener('click', function () { remove(); opened = false; run(); });
    close.addEventListener('click', remove);
    box.appendChild(msg);
    box.appendChild(go);
    box.appendChild(close);
    root.appendChild(box);
    (document.body || document.documentElement).appendChild(host);
  }
  run();
  if (!opened) offerButton();
})();
