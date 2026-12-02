import MarkdownIt from 'markdown-it';
import {esc} from './editorial-ui.mjs';
const md=new MarkdownIt({html:false,linkify:false}).disable('image');
const block=new Set(['paragraph_open','paragraph_close','heading_open','heading_close','inline','bullet_list_open','bullet_list_close','ordered_list_open','ordered_list_close','list_item_open','list_item_close','blockquote_open','blockquote_close']);
const inline=new Set(['text','softbreak','hardbreak','strong_open','strong_close','em_open','em_close','link_open','link_close']);
function supported(body){
 const tokens=md.parse(body,{});
 let lists=0,quotes=0;
 for(const t of tokens){
  if(!block.has(t.type))return false;
  if(t.type==='heading_open'&&!['h2','h3','h4'].includes(t.tag))return false;
  if(t.type.endsWith('list_open')&&++lists>1)return false;
  if(t.type.endsWith('list_close'))lists--;
  if(t.type==='blockquote_open'&&++quotes>1)return false;
  if(t.type==='blockquote_close')quotes--;
  if(t.type==='inline'&&t.children.some(c=>!inline.has(c.type)||c.type==='link_open'&&(!/^https?:\/\//i.test(c.attrGet('href')??'')||c.attrGet('title'))))return false;
 }
 // References, HTML-like source and image syntax are deliberately left to source mode.
 return !/^\s*\[[^\]]+\]:/m.test(body)&&!/<[^>]+>|!\[/.test(body);
}
export function visualBody(body=''){
 const ok=supported(body);
 return '<div data-visual-authoring data-supported="'+(ok?'yes':'no')+'"><div class="actions" data-editor-switch hidden><button type="button" class="button secondary" data-editor-mode="visual">Visual editor</button><button type="button" class="button secondary" data-editor-mode="markdown">Markdown</button></div><p class="muted" data-editor-message>'+ (ok?'Format your article visually or use optional Markdown.':'This draft contains formatting that needs the Markdown editor. It will not be automatically converted.')+'</p><div data-visual-panel hidden><div class="format-toolbar" role="toolbar" aria-label="Article formatting"><button type="button" data-command="undo" aria-label="Undo">↶</button><button type="button" data-command="redo" aria-label="Redo">↷</button><button type="button" data-command="formatBlock" data-value="p">Paragraph</button><button type="button" data-command="formatBlock" data-value="h2">H2</button><button type="button" data-command="formatBlock" data-value="h3">H3</button><button type="button" data-command="formatBlock" data-value="h4">H4</button><button type="button" data-command="bold" aria-label="Bold"><strong>B</strong></button><button type="button" data-command="italic" aria-label="Italic"><em>I</em></button><button type="button" data-command="insertUnorderedList">Bullets</button><button type="button" data-command="insertOrderedList">Numbering</button><button type="button" data-command="formatBlock" data-value="blockquote">Quote</button><button type="button" data-command="createLink">Link</button><button type="button" data-command="unlink">Unlink</button></div><div class="visual-content" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Visual article content" spellcheck="true" data-visual-content>'+ (ok?md.render(body):'')+'</div><p class="muted">Pasted text is plain text in this release. Images, tables and advanced formatting use the optional Markdown editor.</p></div><div data-markdown-panel><label for="structured-body">Article content (Markdown)</label><textarea id="structured-body" class="article-body" name="body" maxlength="350000" rows="18" required>\n'+esc(body)+'</textarea></div><p class="muted" data-word-count aria-live="polite"></p><p class="warning" role="alert" data-editor-error hidden></p></div>';
}

// Runs only as a trusted nonce-authorized script on structured authoring pages.
// No network, external scripts, storage, clipboard HTML insertion or user-derived script source.
export function authoringClient(){
 const form=document.querySelector('form:has([data-visual-authoring])');
 if(!form)return;
 const root=form.querySelector('[data-visual-authoring]'),visual=root.querySelector('[data-visual-content]'),panel=root.querySelector('[data-visual-panel]'),markdown=root.querySelector('[data-markdown-panel]'),body=markdown.querySelector('textarea'),error=root.querySelector('[data-editor-error]'),count=root.querySelector('[data-word-count]');
 const switcher=root.querySelector('[data-editor-switch]'),supported=root.dataset.supported==='yes';
 let mode='markdown',changed=false,dirty=false,submitting=false,sourceEdited=false;
 const showError=s=>{error.textContent=s;error.hidden=!s};
 const words=s=>s.trim()?s.trim().split(/\s+/u).length:0;
 const updateCount=()=>{count.textContent=words(mode==='visual'?visual.innerText:body.value)+' words (approx.)'};
 const escapeText=s=>s.replace(/\\/g,'\\\\').replace(/([*`_\[\]<>~#|!])/g,'\\$1').replace(/(^|\n)([ \t]*)([-+]|\d+\.)(?= )/g,'$1$2\\$3').replace(/(^|\n)([ \t]*)(>)/g,'$1$2\\$3');
 const safeLink=s=>{try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!/[\s<>\\]/.test(s)}catch{return false}};
 const fail=()=>{throw Error('This formatting cannot be safely converted. Undo the unsupported change or use Markdown mode.')};
 function inlineNode(node){
  if(node.nodeType===3)return escapeText(node.nodeValue.replace(/\u00a0/g,' '));
  if(node.nodeType!==1)return fail();
  const tag=node.tagName.toLowerCase(),inner=()=>Array.from(node.childNodes).map(inlineNode).join('');
  if(tag==='br')return '  \n';
  if(tag==='b'||tag==='strong')return '**'+inner()+'**';
  if(tag==='i'||tag==='em')return '*'+inner()+'*';
  if(tag==='a'){const href=node.getAttribute('href');if(!safeLink(href))return fail();return '['+inner()+'](<'+href+'>)'}
  if(tag==='span'&&!node.hasAttribute('style')&&!node.hasAttribute('class'))return inner();
  return fail();
 }
 const inlines=n=>Array.from(n.childNodes).map(inlineNode).join('');
 function blocks(parent){
  const out=[];let pending=[];
  const flush=()=>{if(pending.length){const s=pending.map(inlineNode).join('').trim();if(s)out.push(s);pending=[]}};
  for(const n of parent.childNodes){
   const t=n.nodeType===1?n.tagName.toLowerCase():'';
   if(['p','div','h2','h3','h4','blockquote','ul','ol'].includes(t)){
    flush();
    if(t==='p'||t==='div'){
     const nested=Array.from(n.children).some(c=>['P','DIV','H2','H3','H4','BLOCKQUOTE','UL','OL'].includes(c.tagName));
     const s=nested?blocks(n):inlines(n).trim();if(s)out.push(s);
    }else if(/^h[234]$/.test(t)){const s=inlines(n).trim();if(s)out.push('#'.repeat(Number(t[1]))+' '+s)}
    else if(t==='blockquote'){const s=blocks(n);if(s)out.push(s.split('\n').map(l=>'> '+l).join('\n'))}
    else {
     if(Array.from(n.children).some(c=>c.tagName!=='LI'))return fail();
     const start=t==='ol'?Number(n.getAttribute('start')??'1'):1;
     if(!Number.isSafeInteger(start)||start<1||start>999999999)return fail();
     const items=Array.from(n.children).map((li,i)=>{
      if(li.querySelector('ul,ol,blockquote,h2,h3,h4'))return fail();
      const s=blocks(li);if(!s)return fail();
      const marker=t==='ol'?String(start+i)+'. ':'- ';
      return marker+s.split('\n').map((l,j)=>j?' '.repeat(marker.length)+l:l).join('\n');
     });
     out.push(items.join('\n'));
    }
   }else if(n.nodeType===3&&/^\s*$/.test(n.nodeValue)&&!pending.length)continue;
   else pending.push(n);
  }
  flush();return out.join('\n\n');
 }
 function serialize(){
  const text=blocks(visual);
  if(!text.trim()||text.length>350000)throw Error('Article content is required and must not exceed 350,000 characters.');
  return text+'\n';
 }
 function switchMode(next){
  if(next===mode)return;
  if(next==='visual'){
   // Source edits cannot be reparsed client-side. Save and reopen first.
   if(!supported||sourceEdited){showError('Save Markdown changes and reopen the draft before returning to visual mode.');return}
   mode='visual';panel.hidden=false;markdown.hidden=true;body.required=false;
  }else{
   if(changed){try{body.value=serialize()}catch(e){showError(e.message);return}}
   mode='markdown';panel.hidden=true;markdown.hidden=false;body.required=true;
  }
  showError('');updateCount();
  for(const b of switcher.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.editorMode===mode));
 }
 switcher.hidden=!supported;
 switcher.addEventListener('click',e=>{const b=e.target.closest('[data-editor-mode]');if(b)switchMode(b.dataset.editorMode)});
 if(supported)switchMode('visual');else updateCount();
 let selection=null;
 document.addEventListener('selectionchange',()=>{const s=getSelection();if(s.rangeCount&&visual.contains(s.anchorNode)&&visual.contains(s.focusNode))selection=s.getRangeAt(0).cloneRange()});
 const toolbar=root.querySelector('[role=toolbar]');
 toolbar.addEventListener('mousedown',e=>{if(e.target.closest('button'))e.preventDefault()});
 toolbar.addEventListener('click',e=>{
  const b=e.target.closest('[data-command]');if(!b||mode!=='visual')return;
  visual.focus();if(selection&&visual.contains(selection.commonAncestorContainer)){const s=getSelection();s.removeAllRanges();s.addRange(selection)}
  let val=b.dataset.value??null;
  if(b.dataset.command==='createLink'){if(getSelection().isCollapsed){showError('Select the link text first.');return}val=prompt('Enter an HTTP(S) link');if(val===null)return;if(!safeLink(val)){showError('Use an HTTP(S) URL without credentials.');return}}
  document.execCommand('styleWithCSS',false,false);
  document.execCommand(b.dataset.command,false,val);changed=true;dirty=true;showError('');updateCount();
 });
 visual.addEventListener('input',()=>{changed=true;dirty=true;updateCount()});
 visual.addEventListener('paste',e=>{e.preventDefault();const text=e.clipboardData?.getData('text/plain')??'';document.execCommand('insertText',false,text);changed=true;dirty=true;updateCount()});
 visual.addEventListener('drop',e=>e.preventDefault());
 body.addEventListener('input',()=>{sourceEdited=true;dirty=true;updateCount()});
 const title=form.elements.namedItem('title'),slug=form.elements.namedItem('slug');
 if(title&&slug&&!slug.readOnly){let manual=!!slug.value;slug.addEventListener('input',()=>{manual=true});title.addEventListener('input',()=>{if(!manual)slug.value=title.value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80).replace(/-+$/,'')})}
 // Source rows retain their original indices; only new, unused indices can be reused.
 const list=form.querySelector('[data-source-list]'),add=form.querySelector('[data-add-source]'),template=form.querySelector('template[data-source-template]');
 if(list&&add&&template){
  const refresh=()=>{const rows=list.querySelectorAll('[data-source-index]');add.disabled=rows.length>=100;form.querySelector('[data-source-count]').textContent=rows.length+' source slots';};
  // JS mode starts with existing sources and a single blank source; no-JS retains five slots.
  const initial=Array.from(list.querySelectorAll('[data-source-index][data-new]'));
  initial.slice(1).forEach(row=>row.remove());
  const bind=row=>{
   const remove=row.querySelector('[data-remove-source]');if(!remove)return;remove.hidden=false;
   remove.addEventListener('click',()=>{
    if(row.hasAttribute('data-new')){if(Array.from(row.querySelectorAll('input')).some(i=>i.value.trim())&&!confirm('Remove this unsaved source?'))return;row.remove()}
    else {const check=row.querySelector('input[type=checkbox]');check.checked=!check.checked;row.classList.toggle('marked-remove',check.checked);remove.textContent=check.checked?'Undo removal':'Remove source'}
    dirty=true;refresh();
   });
  };
  list.querySelectorAll('[data-source-index]').forEach(bind);
  add.hidden=false;add.addEventListener('click',()=>{
   const used=new Set(Array.from(list.querySelectorAll('[data-source-index]'),r=>Number(r.dataset.sourceIndex)));
   let i=0;while(used.has(i))i++;if(i>=100)return;
   const fragment=template.content.cloneNode(true),row=fragment.querySelector('[data-source-index]');
   row.dataset.sourceIndex=String(i);row.querySelector('summary').textContent='Source '+(i+1)+' (optional)';
   for(const el of row.querySelectorAll('[name]'))el.name=el.name.replace('authority-INDEX-','authority-'+i+'-');
   for(const label of row.querySelectorAll('label'))if(label.firstChild?.nodeType===3)label.firstChild.nodeValue=label.firstChild.nodeValue.replace('Source INDEX','Source '+(i+1));
   const following=Array.from(list.children).find(r=>Number(r.dataset.sourceIndex)>i);list.insertBefore(fragment,following??null);row.open=true;bind(row);row.querySelector('input').focus();dirty=true;refresh();
  });refresh();
 }
 form.addEventListener('input',()=>{dirty=true});
 form.addEventListener('change',()=>{dirty=true});
 window.addEventListener('beforeunload',e=>{if(dirty&&!submitting){e.preventDefault();e.returnValue=''}});
 form.addEventListener('submit',e=>{
  if(mode==='visual'&&changed){try{body.value=serialize()}catch(err){e.preventDefault();showError(err.message);error.scrollIntoView({block:'nearest'});return}}
  if(!body.value.trim()){e.preventDefault();showError('Article content is required.');error.scrollIntoView({block:'nearest'});return}
  submitting=true;
 });
}
