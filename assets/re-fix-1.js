/* ROOF EXPRESS: keyboard and header fixes for every page. Works on the finished page, so the app code stays untouched. */
(function(){
var d=document,$=function(s,r){return(r||d).querySelector(s)};
/* 1. header becomes solid after scrolling on the plain pages (the app pages do this themselves) */
var plain=!$('#root'),hd=$('#main-header');
if(plain&&hd){var on=function(){var s=scrollY>50;hd.classList.toggle('re-solid',s)};addEventListener('scroll',on,{passive:true});on()}
/* 2. skip link */
d.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('.re-skip');if(!a)return;var m=$('main');if(!m)return;e.preventDefault();m.setAttribute('tabindex','-1');m.focus({preventScroll:true});m.scrollIntoView({block:'start'})});
/* 3. phone menu: dialog, focus stays inside, Escape closes */
var last=null;
function parts(){var c=$('[data-testid="button-close-menu"],#rx-menu-close');return{close:c,menu:c&&c.parentElement,open:$('[data-testid="button-mobile-menu"],#rx-menu-open')}}
function shown(m){return m&&!m.classList.contains('translate-x-full')}
function sync(){var p=parts();if(!p.menu||!p.open)return;var s=shown(p.menu),l=p.menu.getAttribute('aria-label');
 if(!l){p.menu.setAttribute('role','dialog');p.menu.setAttribute('aria-modal','true');p.menu.setAttribute('aria-label','Menu')}
 if(p.open.getAttribute('aria-expanded')!==String(s))p.open.setAttribute('aria-expanded',String(s));
 if(p.menu.inert===s)p.menu.inert=!s;
 if(s&&!last){last=p.open;setTimeout(function(){p.close.focus()},60)}else if(!s&&last){var o=last;last=null;if(d.activeElement===d.body||p.menu.contains(d.activeElement))o.focus()}}
var seen=null;function watch(){var p=parts();if(p.menu&&p.menu!==seen){seen=p.menu;new MutationObserver(sync).observe(p.menu,{attributes:true,attributeFilter:['class']});sync()}}
/* 4. desktop menus */
function drops(){return d.querySelectorAll('#main-header nav .group>button')}
function setDrop(b,v){b.setAttribute('aria-expanded',v?'true':'false');b.parentElement.classList.toggle('re-open',v)}
function prep(){watch();drops().forEach(function(b){if(!b.hasAttribute('aria-expanded'))b.setAttribute('aria-expanded','false')})}
d.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('#main-header nav .group>button');drops().forEach(function(x){if(x!==b)setDrop(x,false)});if(b&&e.detail===0)setDrop(b,b.getAttribute('aria-expanded')!=='true')});
d.addEventListener('focusout',function(e){var g=e.target.closest&&e.target.closest('#main-header nav .group');if(g&&e.relatedTarget&&!g.contains(e.relatedTarget)){var b=$('button',g);b&&setDrop(b,false);g.classList.remove('re-shut')}});
d.addEventListener('mouseover',function(e){var g=e.target.closest&&e.target.closest('#main-header nav .group.re-shut');g||d.querySelectorAll('.re-shut').forEach(function(x){x.classList.remove('re-shut')})});
d.addEventListener('keydown',function(e){var p=parts();
 if(e.key==='ArrowDown'){var b=e.target.closest&&e.target.closest('#main-header nav .group>button');if(b){e.preventDefault();setDrop(b,true);b.parentElement.classList.remove('re-shut');var a=$('a',b.parentElement);a&&setTimeout(function(){a.focus()},60)}}
 if(e.key==='Escape'){if(shown(p.menu)){p.close.click();return}var g=e.target.closest&&e.target.closest('#main-header nav .group');if(g){var k=$('button',g);setDrop(k,false);k.focus();g.classList.add('re-shut')}}
 if(e.key==='Tab'&&shown(p.menu)){var f=[].filter.call(p.menu.querySelectorAll('a[href],button'),function(x){return x.offsetParent});var a0=f[0],z=f[f.length-1];if(!p.menu.contains(d.activeElement)){e.preventDefault();a0.focus()}else if(e.shiftKey&&d.activeElement===a0){e.preventDefault();z.focus()}else if(!e.shiftKey&&d.activeElement===z){e.preventDefault();a0.focus()}}});
/* 5. names for things without a name */
function names(){var i=$('input[placeholder="Search articles..."]');i&&!i.getAttribute('aria-label')&&i.setAttribute('aria-label','Search articles');d.querySelectorAll('iframe[src*="cloudflarestream"]:not([title]),iframe[src*="cloudflarestream"][title=""]').forEach(function(f){f.title='ROOF EXPRESS company introduction video'})}
var t=0;function soon(){if(t)return;t=setTimeout(function(){t=0;prep();names()},300)}
function start(){prep();names();new MutationObserver(soon).observe(d.body,{childList:true,subtree:true})}
if(d.readyState==='complete')setTimeout(start,300);else addEventListener('load',function(){setTimeout(start,300)});
})();
