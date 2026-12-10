// Presentation only. All roles, records and capabilities are loaded by the caller.
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const statusNames={draft:'Draft','in-review':'In review',approved:'Approved','publication-requested':'Publication requested',published:'Published',withdrawn:'Withdrawn'};
export const kindNames={article:'Article',judgment:'Judgment',statute:'Bare act',news:'Legal news'};
export const state=s=>'<span class="status '+esc(Object.hasOwn(statusNames,s)?s:'')+'">'+esc(statusNames[s]??s)+'</span>';
export const date=s=>Number.isSafeInteger(s)&&s>=0?new Date(s*1000).toISOString().slice(0,10):'—';
export const shortHash=(s,label='Revision')=>'<details class="technical"><summary>'+esc(label)+' '+esc(String(s).slice(0,12))+'…</summary><code>'+esc(s)+'</code></details>';
export const link=(href,label,cls='')=>'<a class="'+esc(cls)+'" href="'+esc(href)+'">'+esc(label)+'</a>';
const navLink=(href,label,active)=>'<a href="'+esc(href)+'"'+(active?' aria-current="page"':'')+'>'+esc(label)+'</a>';
const css=`
*{box-sizing:border-box}html{color-scheme:light}body{margin:0;background:#f4f6f9;color:#182e43;font:14px/1.55 system-ui,sans-serif}a{color:#245479;text-decoration:none}a:hover{text-decoration:underline}a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,summary:focus-visible{outline:3px solid #b48a3c;outline-offset:2px}button,input,textarea,select{font:inherit}button,.button{display:inline-flex;align-items:center;justify-content:center;border:1px solid #173b5c;border-radius:5px;background:#173b5c;color:white;font-weight:600;padding:9px 14px;cursor:pointer;text-decoration:none}.button.secondary{color:#173b5c;background:white;border-color:#cbd6df}button:hover,.button:hover{background:#234e73;color:white;text-decoration:none}.skip{position:absolute;left:8px;top:-70px;z-index:10;background:white;padding:10px}.skip:focus{top:8px}.shell{display:grid;grid-template-columns:230px minmax(0,1fr);min-height:100vh}.sidebar{margin:0;border:0;border-radius:0;background:#102b43;color:#e6edf4;padding:24px 16px;display:flex;flex-direction:column;gap:25px}.brand{font-family:Georgia,serif;font-size:24px;line-height:1.2;color:white;letter-spacing:-.6px}.brand em{font-style:normal;color:#c9a45b}.eyebrow{font-size:10px;text-transform:uppercase;letter-spacing:1.6px;font-weight:700;color:#74879a}.sidebar .eyebrow{color:#b7c6d4}.sidebar nav{display:grid;gap:5px}.sidebar nav a{display:block;padding:10px 12px;border-radius:5px;color:#e7edf2}.sidebar nav a[aria-current=page]{background:#26445f;color:white;box-shadow:inset 3px 0 #c6a15b;font-weight:650}.sidebar-footer{margin-top:auto;border-top:1px solid #38536a;padding-top:16px;color:#bacbd9;font-size:12px}.sidebar-footer a{color:white}.workspace{min-width:0}.topbar{background:white;border-bottom:1px solid #dce3e9;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px clamp(16px,3vw,36px);flex-wrap:wrap}.topbar .context{font-size:12px;color:#52677a}.topbar strong{font-size:12px}.private-dot{display:inline-block;width:7px;height:7px;background:#39765f;border-radius:100%;margin-right:7px}.main{max-width:1500px;margin:auto;padding:26px clamp(14px,3vw,36px) 40px;min-width:0}h1,h2,h3{font-family:Georgia,serif;color:#102b43;line-height:1.22;overflow-wrap:anywhere}h1{font-size:clamp(25px,3vw,36px);margin:6px 0 16px}h2{font-size:21px;margin:0 0 12px}h3{font-size:17px}p{margin:8px 0 13px}.muted,small{color:#52677a}.grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:16px}.panel,section,article,aside{min-width:0;background:white;border:1px solid #dce3e9;border-radius:7px;padding:18px;margin:0 0 14px;overflow-wrap:anywhere}.stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin:18px 0}.stat{display:block;background:white;border:1px solid #dce3e9;border-radius:7px;padding:17px;color:#18344f}.stat strong{display:block;font-size:29px;line-height:1.3;font-variant-numeric:tabular-nums}.stat span{font-size:12px;color:#52677a}.heading-row{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}.filters{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr) auto;gap:10px;align-items:end}.filters label{margin:0}.actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.tabs+.warning+.actions{margin-bottom:14px}.doc-list{display:grid}.doc-row{display:grid;grid-template-columns:minmax(0,2.5fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr);align-items:center;gap:12px;padding:14px 0;border-top:1px solid #e2e8ee;overflow-wrap:anywhere}.doc-row a{font-weight:650}.doc-head{font-size:11px;letter-spacing:.6px;text-transform:uppercase;color:#52677a}.status{display:inline-block;font-size:11px;font-weight:650;background:#edf1f5;color:#40566a;padding:3px 8px;border-radius:4px;white-space:normal}.status.in-review{background:#fff3dd;color:#82580a}.status.approved{background:#e5f2eb;color:#236044}.status.withdrawn{background:#f0e9e7;color:#754f48}.tabs{display:flex;flex-wrap:wrap;gap:4px;margin:18px 0;border-bottom:1px solid #dce3e9}.tabs a{padding:10px 13px;border-bottom:3px solid transparent;color:#52677a;font-weight:600}.tabs a[aria-current=page]{border-color:#a98136;color:#102b43}.doc-meta{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.technical{font-size:12px;color:#52677a;margin-top:10px;overflow-wrap:anywhere}.technical summary{cursor:pointer}.technical code,code{overflow-wrap:anywhere;word-break:break-word}.warning{background:#fff9ed;border:1px solid #ead9b8;border-left:3px solid #b89859;padding:12px;margin:12px 0 18px;border-radius:4px}.row{border-bottom:1px solid #e3e9ef;padding:10px 0}.row:last-child{border-bottom:0}.row a{font-weight:650}.proof{font:17px/1.75 Georgia,serif}.proof pre,pre{white-space:pre-wrap;overflow-wrap:anywhere}.proof img{display:none}.proof table{display:block;max-width:100%;overflow:auto}table{border-collapse:collapse;width:100%}td,th{border:1px solid #dce3e9;padding:7px}label{display:block;margin:10px 0 6px;font-weight:600}textarea,input:not([type=checkbox]):not([type=radio]),select{width:100%;min-width:0;padding:10px;border:1px solid #b8c5d1;border-radius:5px;background:white;color:#182e43}textarea{resize:vertical;display:block}textarea[name=raw]{min-height:440px;font:13px/1.55 monospace}.check{font-weight:450;display:flex;gap:8px;align-items:flex-start}.check input{margin-top:5px;flex:none}.approval-scope{min-width:0;margin:18px 0;padding:12px;border:1px solid #dce3e9;border-radius:5px}.approval-scope legend{font-weight:650;padding:0 6px}.approval-scope p{margin:0 0 10px}.approval-scope .check{margin:10px 0}form+form{margin-top:14px}form button{margin-top:8px}.filters button{margin:0}.review-item{border:1px solid #e0e6ec;padding:12px;border-radius:5px;margin:10px 0}.review-item label:first-child{margin-top:0}.empty{text-align:center;padding:28px 12px;color:#52677a}.footer{color:#60758a;font-size:11px;margin:20px 0}.meta-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.meta-grid dt{font-size:11px;font-weight:650;text-transform:uppercase;color:#60758a}.meta-grid dd{margin:3px 0;overflow-wrap:anywhere}.stack>*+*{margin-top:10px}
.authoring h2{margin:24px 0 10px}.authoring h2:first-child{margin-top:0}.subject-picker{border:1px solid #dce3e9;border-radius:6px;padding:12px;margin:18px 0;min-width:0}.subject-picker legend{font-weight:650}.subject-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 12px}.subject-grid label{margin:4px 0;overflow-wrap:anywhere}.authority-row{border:1px solid #dce3e9;border-radius:5px;margin:9px 0;padding:12px;overflow-wrap:anywhere}.authority-row summary{cursor:pointer;font-weight:650}.article-body{font:15px/1.65 system-ui,sans-serif;min-height:350px}@media(max-width:690px){.subject-grid{grid-template-columns:1fr}} 
.format-toolbar{display:flex;flex-wrap:wrap;gap:5px;padding:8px;border:1px solid #cbd6df;background:#eef2f6;border-radius:5px 5px 0 0}.format-toolbar button{padding:6px 9px;margin:0;background:white;color:#173b5c;border-color:#cbd6df;min-width:33px}.format-toolbar button:hover{background:#e2eaf1;color:#102b43}.visual-content{background:white;border:1px solid #b8c5d1;border-top:0;min-height:350px;padding:18px;overflow-wrap:anywhere;font:17px/1.7 Georgia,serif;outline-offset:2px}.inline-image-block{margin:18px 0;padding:12px;background:#f6f8fa;border:1px solid #cbd6df;border-radius:5px;max-width:100%;font:14px/1.5 system-ui,sans-serif}.inline-image-block img{display:block;max-width:100%;max-height:360px;width:auto;height:auto;margin:0 auto 10px;object-fit:contain}.inline-image-block strong{display:block;overflow-wrap:anywhere}.inline-image-controls{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.inline-image-controls button{padding:5px 9px;background:white;color:#173b5c;border:1px solid #cbd6df;margin:0}.visual-content:empty:before{content:'Write your article here…';color:#788897;pointer-events:none}.visual-content blockquote{border-left:3px solid #b89859;padding-left:16px;margin-left:0}.visual-content:focus{outline:3px solid #b48a3c}.marked-remove{border-color:#a15b55;background:#fff5f3}.marked-remove summary{text-decoration:line-through}.authoring [hidden]{display:none!important}
@media(max-width:1050px){.shell{grid-template-columns:192px minmax(0,1fr)}.grid{grid-template-columns:1fr}.filters{grid-template-columns:1fr 1fr}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:690px){.shell{display:block}.sidebar{padding:12px 14px;gap:9px}.brand{font-size:22px}.sidebar nav{display:flex;flex-wrap:wrap;gap:3px}.sidebar nav a{padding:7px 9px;font-size:12px}.sidebar-footer{display:none}.sidebar .nav-label{display:none}.topbar{padding:10px 14px}.main{padding:18px 12px}.doc-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:5px}.doc-head{display:none}.doc-row .doc-title{grid-column:1/-1}.doc-row .doc-date{font-size:11px}.tabs a{padding:8px}.stats{gap:8px}.stat{padding:12px}.stat strong{font-size:24px}.panel,section,article,aside{padding:14px}.meta-grid{grid-template-columns:1fr}.filters{grid-template-columns:1fr}.heading-row{align-items:stretch}}
.authoring{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,340px);gap:20px;align-items:start}.writing-column,.settings-column{min-width:0}.title-field input{font:600 23px/1.4 Georgia,serif;padding:14px}.settings-group{background:#f8fafc;border:1px solid #dce3e9;border-radius:6px;margin:0 0 12px;padding:12px}.settings-group>summary{cursor:pointer;font-weight:700;color:#173b5c;font-size:15px}.settings-column .meta-grid,.settings-column .subject-grid{grid-template-columns:1fr;gap:2px}.settings-column .subject-picker{border:0;padding:0;margin:12px 0 0}.settings-column .subject-picker legend{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.settings-column .subject-grid{max-height:260px;overflow:auto}.settings-column .authority-row{background:white}.visual-content{min-height:540px;overflow-wrap:anywhere}.visual-content table{table-layout:fixed}.visual-content td,.visual-content th{min-width:0;overflow-wrap:anywhere}.visual-content th{background:#eef2f6}.format-toolbar{position:sticky;top:0;z-index:2}.format-toolbar button[aria-pressed=true],.authoring [data-editor-mode][aria-pressed=true]{background:#173b5c;color:white}.authoring [data-editor-error]{overflow-wrap:anywhere}.writing-column [data-visual-authoring]{min-width:0}.article-body{min-height:540px}
@media(max-width:1150px){.authoring{grid-template-columns:1fr}.settings-column .meta-grid,.settings-column .subject-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:690px){.settings-column .meta-grid,.settings-column .subject-grid{grid-template-columns:1fr}.visual-content,.article-body{min-height:360px}.format-toolbar{position:static}.title-field input{font-size:19px}}

/* Structured writing routes occupy the full workspace; navigation and settings can be hidden independently. */
.shell.authoring-shell{grid-template-columns:184px minmax(0,1fr)}
.authoring-shell .main{max-width:none;padding:18px clamp(12px,1.8vw,28px) 32px}
.authoring-shell .topbar{padding:10px clamp(12px,1.8vw,28px)}
.authoring-shell .sidebar{padding:20px 12px;min-width:0}
.authoring-shell .sidebar .brand{font-size:22px}
.authoring-shell .workspace-controls{display:flex;gap:7px;align-items:center;flex-wrap:wrap}
.authoring-shell .workspace-controls button{font-size:12px;padding:6px 10px}
.authoring-shell [hidden]{display:none!important}
.shell.authoring-shell.navigation-collapsed{grid-template-columns:minmax(0,1fr)}
.authoring-shell .authoring{grid-template-columns:minmax(0,1fr) minmax(250px,clamp(250px,22vw,310px));gap:18px}
.authoring-shell .authoring.settings-collapsed{grid-template-columns:minmax(0,1fr)}
.authoring-shell .writing-column{min-width:0}
.authoring-shell .visual-content,.authoring-shell .article-body{min-height:clamp(540px,68vh,1100px)}
.authoring-shell .settings-column .meta-grid,.authoring-shell .settings-column .subject-grid{grid-template-columns:1fr}
@media(max-width:900px){.authoring-shell .authoring{grid-template-columns:minmax(0,1fr)}.authoring-shell .settings-column .meta-grid,.authoring-shell .settings-column .subject-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:690px){.shell.authoring-shell,.shell.authoring-shell.navigation-collapsed{display:block}.authoring-shell .settings-column .meta-grid,.authoring-shell .settings-column .subject-grid{grid-template-columns:1fr}.authoring-shell .visual-content,.authoring-shell .article-body{min-height:420px}}

/* Editorial navigation rail and article-end metadata panels. */
.sidebar nav a:has(.sidebar-link-label){display:flex;align-items:center;gap:10px}
.sidebar nav a svg{flex:none}
.authoring-shell .workspace-controls .sidebar-toggle{display:grid;place-items:center;width:36px;height:36px;padding:0}
.authoring-shell .sidebar-toggle[aria-expanded=false] svg{transform:scaleX(-1)}
.shell.authoring-shell.navigation-collapsed{grid-template-columns:56px minmax(0,1fr)}
.authoring-shell.navigation-collapsed .sidebar{padding:14px 6px}
.authoring-shell.navigation-collapsed .sidebar-brand,.authoring-shell.navigation-collapsed .sidebar .sidebar-footer,.authoring-shell.navigation-collapsed .sidebar .nav-label,.authoring-shell.navigation-collapsed .sidebar-link-label{display:none}
.authoring-shell.navigation-collapsed .sidebar nav a{justify-content:center;padding:10px 6px}
.authoring-shell .references-panel,.authoring-shell .seo-panel{margin-top:20px}
.authoring-shell .references-panel .authority-row{background:white}
.seo-counts{display:flex;flex-wrap:wrap;gap:12px;color:#52677a;font-size:12px;margin:8px 0}
.seo-preview{display:grid;gap:6px;border:1px solid #dce3e9;border-radius:6px;padding:14px;background:white;overflow-wrap:anywhere}
.seo-preview-title{font-size:18px;color:#245bb3}
.seo-site,.seo-preview-description{font-size:13px;color:#52677a}
.featured-picker-dialog{width:min(1000px,94vw)}.featured-picker-dialog [hidden],.featured-image-panel [hidden]{display:none!important}.media-picker-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,150px),1fr));gap:12px;margin:14px 0}.media-picker-tile{display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:6px;padding:7px;background:white;color:#182d41;border:1px solid #dce3e9;border-radius:8px;min-width:0;text-align:left;font-weight:500;overflow-wrap:anywhere}.media-picker-tile:hover{background:#f2f5f7;color:#182d41}.media-picker-tile[aria-pressed=true]{border:2px solid #173b5c;padding:6px;box-shadow:0 0 0 2px #ccd9e5}.media-picker-tile img{width:100%;height:112px;object-fit:contain;background:#edf1f4;border-radius:4px}.media-picker-tile span{font-size:13px}.media-picker-tile small{font-size:11px}.featured-selection-summary{display:grid;gap:6px;margin:10px 0;overflow-wrap:anywhere}.featured-selection-summary img{width:100%;max-height:180px;height:auto;object-fit:contain;background:#f2f5f7;border-radius:6px}.featured-selection-summary p{margin:0}.featured-image-panel [data-remove-featured]:disabled,.featured-picker-dialog button:disabled{opacity:.55;cursor:not-allowed}.saved-featured-preview{border-top:1px solid #dce3e9;padding-top:6px}.saved-featured-preview .featured-proof img{max-height:100px}.featured-proof{margin:12px 0;overflow-wrap:anywhere}.featured-proof img{display:block;width:100%;max-height:420px;object-fit:contain;background:#f2f5f7;border-radius:6px}.featured-image-panel .featured-proof img{max-height:160px}.featured-proof figcaption{font-size:13px;color:#52677a}.featured-image-empty{min-height:100px;display:grid;place-items:center;border:1px dashed #9baebd;border-radius:6px;background:white;color:#8195a6;margin-top:12px}
@media(max-width:690px){.shell.authoring-shell.navigation-collapsed{display:block}.authoring-shell.navigation-collapsed .sidebar{padding:6px}.authoring-shell.navigation-collapsed .sidebar nav{display:flex;flex-wrap:wrap;gap:4px}.authoring-shell.navigation-collapsed .sidebar nav a{padding:6px 10px}}

/* Viewport-pinned editorial sidebars: independent scroll regions, no page-wide toggle bar. */
.sidebar-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:6px;min-width:0}
.sidebar-brand{min-width:0}
.authoring-shell .sidebar-heading{flex-wrap:nowrap}.authoring-shell .sidebar-heading .brand{font-size:18px;white-space:nowrap}
.authoring-shell .sidebar-heading .navigation-toggle{margin-left:auto;flex-shrink:0}
.authoring-shell .sidebar-toggle{display:grid;place-items:center;width:36px;height:36px;padding:0;flex:none}
.authoring-shell .navigation-toggle{background:transparent;border:1px solid #43617a;border-radius:5px;color:#e6eff6}
.authoring-shell .navigation-toggle:hover{background:#31516e;color:white}
.authoring-shell.navigation-collapsed .sidebar-heading{justify-content:center}
.authoring-shell.navigation-collapsed .sidebar-heading .navigation-toggle{margin:0}
.settings-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px;border-bottom:1px solid #dce3e9;background:#fff;flex:none}
.settings-heading strong{font-size:13px;color:#173b5c}
.settings-dock{min-width:0}
@media(min-width:901px){
 .shell>.sidebar{position:sticky;top:0;align-self:start;height:100vh;height:100dvh;min-height:0;overflow-y:auto;overscroll-behavior-y:contain}
 .authoring-shell.workspace-enhanced{--settings-width:clamp(250px,22vw,310px);--settings-rail:46px}
 .authoring-shell.workspace-enhanced .workspace{min-width:0;padding-right:var(--settings-width)}
 .authoring-shell.workspace-enhanced.settings-collapsed .workspace{padding-right:var(--settings-rail)}
 .authoring-shell.workspace-enhanced .authoring{grid-template-columns:minmax(0,1fr)}
 .authoring-shell.workspace-enhanced .settings-dock{position:fixed;inset:0 0 0 auto;width:var(--settings-width);height:100vh;height:100dvh;display:flex;flex-direction:column;background:#f6f8fa;border-left:1px solid #dce3e9;z-index:10}
 .authoring-shell.workspace-enhanced .settings-dock .settings-column{overflow-y:auto;overscroll-behavior-y:contain;min-height:0;flex:1;padding:10px 12px 18px}
 .authoring-shell.workspace-enhanced.settings-collapsed .settings-dock{width:var(--settings-rail)}
 .authoring-shell.workspace-enhanced.settings-collapsed .settings-heading{padding:5px;justify-content:center}
 .authoring-shell.workspace-enhanced.settings-collapsed .settings-heading strong{display:none}
}
@media(max-width:900px){
 .authoring-shell.workspace-enhanced .settings-dock{position:fixed;right:0;top:0;width:min(310px,calc(100vw - 48px));max-height:100vh;max-height:100dvh;display:flex;flex-direction:column;z-index:20;background:#f6f8fa;border-left:1px solid #dce3e9;box-shadow:-3px 0 12px #102b4320}
 .authoring-shell.workspace-enhanced .settings-column{overflow-y:auto;overscroll-behavior-y:contain;min-height:0;flex:1;padding:10px 12px 18px}
 .authoring-shell.workspace-enhanced.settings-collapsed .settings-dock{width:44px;box-shadow:none}
 .authoring-shell.workspace-enhanced.settings-collapsed .settings-heading{padding:4px;justify-content:center}
 .authoring-shell.workspace-enhanced.settings-collapsed .settings-heading strong{display:none}
 .authoring-shell.workspace-enhanced .topbar{padding-right:50px}
}

/* Article-end tab strip and top editorial actions. */
.article-end-panels{margin-top:20px}
.article-end-tabs{display:flex;gap:4px;border-bottom:1px solid #cbd6df;margin-bottom:0}
.article-end-tabs button{flex:0 1 auto;border:1px solid transparent;border-bottom:3px solid transparent;border-radius:5px 5px 0 0;background:transparent;color:#52677a;padding:10px 20px;font-weight:650}
.article-end-tabs button[aria-selected=true]{background:white;border-color:#dce3e9;border-bottom-color:#b89859;color:#102b43}
.article-end-panels.tabs-enhanced .settings-group{margin-top:0;border-radius:0 0 6px 6px}
.article-end-panels.tabs-enhanced .settings-group>summary{display:none}
.editorial-actionbar{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid #dce3e9;padding:10px 0;margin:0 0 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.editorial-actionbar small{max-width:100%}
.editorial-actionbar button{margin:0}
@media(min-width:691px) and (max-width:900px){.authoring-shell>.sidebar{position:sticky;top:0;align-self:start;height:100dvh;overflow-y:auto;overscroll-behavior-y:contain}}
@media(max-width:900px){.authoring-shell.workspace-enhanced .workspace{padding-right:44px}.authoring-shell.workspace-enhanced .topbar{padding-right:12px}}
@media(max-width:690px){.authoring-shell.workspace-enhanced>.sidebar{position:sticky;top:0;z-index:8;max-height:38dvh;overflow-y:auto;padding-right:50px}.authoring-shell.workspace-enhanced.navigation-collapsed>.sidebar{padding-right:50px}.authoring-shell.navigation-collapsed .sidebar-heading{justify-content:flex-start}.editorial-actionbar{position:static}.article-end-tabs button{padding:8px 12px}}

@media(min-width:691px){.authoring-shell .format-toolbar{top:var(--actionbar-height,64px)}}
/* Consistent chrome, spacing and account navigation. */
.sidebar-heading{align-items:center;min-height:40px}
.authoring-shell .sidebar-heading .brand{font-size:17px;white-space:normal;line-height:1.15}
.authoring-shell .sidebar-heading .navigation-toggle{width:32px;height:32px}
.sidebar nav a{min-height:42px;align-items:center}
.sidebar nav a svg{width:18px;height:18px}
.topbar .context{min-width:0;overflow-wrap:anywhere}
.account-link{display:inline-flex;gap:6px;align-items:center;color:#173b5c;font-weight:600;text-transform:capitalize}
.account-link svg{width:16px;height:16px}
.authoring-shell .main{padding-top:16px}
.authoring-shell .main>h1{font-size:clamp(24px,2.3vw,32px);margin:6px 0 12px}
.authoring-shell .main>.tabs{margin:12px 0}
.authoring-shell .main>.warning{margin:10px 0 14px;padding:9px 12px;font-size:13px}
.authoring-shell .main>section{padding:clamp(12px,1.5vw,20px)}
.authoring-shell .main>section>h2{margin:0 0 5px}
.authoring-shell .settings-heading{min-height:58px;padding:10px 12px}
.authoring-shell .settings-heading .sidebar-toggle{width:32px;height:32px}
.authoring-shell .editorial-actionbar{justify-content:flex-end;gap:8px;padding:8px 0}
.authoring-shell .editorial-actionbar .actions{margin-left:auto;order:2}
.authoring-shell .editorial-actionbar small{flex:1 1 180px;order:1;font-size:12px}
.authoring-shell .editorial-actionbar button{min-height:38px;padding:7px 12px}
.authoring-shell .title-field label{margin-top:0}
.authoring-shell .title-field input{font-size:clamp(19px,2vw,23px);padding:12px}
.authoring-shell .format-toolbar button{min-height:33px}
.authoring-shell .article-end-tabs{gap:0}
.authoring-shell .article-end-tabs button{margin:0;min-width:92px}
.authoring-shell .settings-dock .settings-group{margin:0 0 10px}
.authoring-shell .settings-dock .settings-group>summary{font-size:14px}
.authoring-shell .settings-dock input:not([type=checkbox]),.authoring-shell .settings-dock select{padding:8px}
.account-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0}
.account-facts dt{font-size:12px;color:#52677a}.account-facts dd{margin:2px 0 0;font-weight:600;overflow-wrap:anywhere}
.account-directory{overflow-x:auto}.account-directory table{min-width:480px}.account-directory th{text-align:left;background:#f4f6f9}.account-directory td{overflow-wrap:anywhere}
.account-directory td:first-child{max-width:240px}
.account-directory .status{text-transform:capitalize}
@media(max-width:690px){.authoring-shell .editorial-actionbar .actions{margin-left:0}.authoring-shell .editorial-actionbar small{flex-basis:100%}.account-facts{grid-template-columns:1fr}.authoring-shell .sidebar-heading .brand{font-size:19px}}

/* Native disclosure navigation works without scripts. */
.sidebar-group{min-width:0}
.sidebar-group>summary{display:flex;align-items:center;gap:10px;min-height:42px;padding:10px 12px;border-radius:5px;color:#e7edf2;cursor:pointer;list-style:none}
.sidebar-group>summary::-webkit-details-marker{display:none}
.sidebar-group>summary:hover{background:#26445f}
.sidebar-group>summary>svg{flex:none;width:18px;height:18px}
.sidebar-chevron{margin-left:auto;display:flex}
.sidebar-chevron svg{width:14px;height:14px}
.sidebar-group[open] .sidebar-chevron{transform:rotate(180deg)}
.sidebar-group:has(a[aria-current=page])>summary{font-weight:650;color:white}
.sidebar-children{display:grid;gap:3px;padding-left:9px;margin:3px 0 4px 20px;border-left:1px solid #38536a}
.sidebar .sidebar-children a{font-size:12px;padding:7px 8px;min-height:35px}
.sidebar .sidebar-children a svg{width:15px;height:15px}
.authoring-shell.navigation-collapsed .sidebar-group>summary{justify-content:center;padding:8px 4px}
.authoring-shell.navigation-collapsed .sidebar-chevron{display:none}
.authoring-shell.navigation-collapsed .sidebar-children{margin:3px 0;padding:0;border:0}
.authoring-shell.navigation-collapsed .sidebar-children a{justify-content:center;padding:7px 4px}
.account-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:0 0 14px}
.account-summary>div{background:#f6f8fa;border:1px solid #dce3e9;border-radius:5px;padding:12px;min-width:0}
.account-summary strong{display:block;font-size:23px;color:#173b5c}
.account-summary span{font-size:12px;color:#52677a}
.account-permissions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.account-permissions>div{border-bottom:1px solid #e2e8ee;padding:8px 0}
.account-permissions strong{display:block;font-size:13px}
.account-permissions small{display:block}
@media(min-width:1051px){.filters[action="/studio/documents"]{grid-template-columns:minmax(0,2fr) repeat(3,minmax(0,1fr)) auto}}.release-readiness{list-style:none;padding:0;margin:12px 0}.release-readiness li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;border-bottom:1px solid #e2e8ee;padding:10px 0}.release-readiness li span{color:#40566a}.publication-controls .technical{margin-top:12px}.deployment-timeline{list-style:none;padding:0;margin:16px 0}.deployment-event{border-left:2px solid #dce3e9;padding:12px 16px;margin:0 0 12px;overflow-wrap:anywhere}.deployment-event .heading-row{flex-wrap:wrap;gap:8px}.deployment-event .meta-grid{margin:12px 0}.deployment-event dd{overflow-wrap:anywhere}.publication-status-stack{display:flex;flex-direction:column;align-items:flex-start;gap:4px}.publication-delivery dd{overflow-wrap:anywhere}.account-directory .status.active{background:#e5f2eb;color:#236044}
.account-directory .status.disabled{background:#f0e9e7;color:#754f48}
@media(max-width:690px){.sidebar-group>summary{min-height:35px;padding:7px 9px;font-size:12px}.sidebar-children{margin-left:7px}.account-summary{grid-template-columns:1fr}.account-permissions{grid-template-columns:1fr}}

/* Shared header baseline and compact writing chrome. */
.profile-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.profile-notice{border-left:3px solid #39765f;padding:8px 12px;background:#eef6f1;color:#236044}
.authoring-shell .topbar,.authoring-shell .settings-heading{min-height:58px;align-items:center}
.authoring-shell .topbar{padding-block:10px;gap:8px}
.authoring-shell .topbar .actions{justify-content:flex-end;margin-left:auto;gap:8px}
.authoring-shell .sidebar-heading{min-height:38px}
.authoring-shell .main{padding-top:12px}
.authoring-shell .main>.eyebrow{display:none}
.authoring-shell .main>h1{margin:2px 0 8px;font-size:clamp(23px,2.25vw,30px)}
.authoring-shell .main>.doc-meta{font-size:12px}
.authoring-shell .main>.tabs{margin:6px 0}
.authoring-shell .main>.tabs a{padding:8px 10px}
.authoring-shell .main>.warning{margin:6px 0 10px;padding:6px 10px;font-size:12px}
.authoring-shell .structured-editor-section{padding-top:6px}
.authoring-shell .structured-editor-section .editorial-actionbar{justify-content:space-between;gap:6px;margin-bottom:10px}
.authoring-shell .editor-mode-link{order:0;font-size:12px}
.authoring-shell .structured-editor-section .editorial-actionbar small{order:3;flex-basis:100%;line-height:1.3;text-align:right}
.authoring-shell .structured-editor-section .editorial-actionbar .actions{order:2}
.authoring-shell .writing-column>h2{font-size:18px;margin:16px 0 8px}
.authoring-shell .settings-dock .settings-column{padding-top:12px}
@media(min-width:901px){.authoring-shell .sidebar{padding-top:10px}.authoring-shell.navigation-collapsed .sidebar{padding-top:10px}}
@media(max-width:690px){.profile-fields{grid-template-columns:1fr;gap:0}.authoring-shell .structured-editor-section .editorial-actionbar small{text-align:left}.authoring-shell .topbar .actions{margin-left:0}}

/* A shared desktop header height prevents independently sized flex rows from drifting. */
@media(min-width:901px){
 .authoring-shell{--workspace-header-height:58px}
 .authoring-shell .topbar,.authoring-shell .settings-heading{height:var(--workspace-header-height);min-height:var(--workspace-header-height);max-height:var(--workspace-header-height);flex-shrink:0}
 .authoring-shell .topbar{flex-wrap:nowrap;padding-block:8px}
 .authoring-shell .topbar .context{flex:1 1 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .authoring-shell .topbar .actions{flex:0 0 auto;flex-wrap:nowrap;white-space:nowrap}
 .authoring-shell .sidebar{padding-top:0}
 .authoring-shell .sidebar-heading{height:var(--workspace-header-height);min-height:var(--workspace-header-height);flex-shrink:0}
 .authoring-shell.navigation-collapsed .sidebar{padding-top:0}
}

/* Personal account: readable identity, less duplicate information. */
.account-profile-header{display:flex;align-items:center;gap:14px;padding-bottom:16px;margin-bottom:16px;border-bottom:1px solid #dce3e9}
.account-avatar{display:grid;place-items:center;flex:0 0 52px;width:52px;height:52px;border-radius:50%;background:#eaf0f5;color:#173b5c;font-size:20px;font-weight:650}
.account-profile-identity{min-width:0;flex:1}
.account-profile-identity h2{margin:0;font-size:23px}
.account-profile-identity p{margin:4px 0 0;color:#52677a}
.account-profile-header .status.active{background:#e5f2eb;color:#236044}
.account-profile h3{margin:0 0 8px}
.account-profile label small{font-weight:400}
.account-additional{padding-block:4px}
.account-disclosure{padding:12px 0}
.account-disclosure+.account-disclosure{border-top:1px solid #dce3e9}
.account-disclosure>summary{cursor:pointer;font-weight:650;color:#173b5c;padding:4px 0}
.account-disclosure[open]>summary{margin-bottom:12px}
.account-disclosure .account-facts{padding-top:4px}
@media(max-width:690px){.account-profile-header{gap:10px}.account-avatar{width:42px;height:42px;flex-basis:42px;font-size:17px}.account-profile-identity h2{font-size:19px}}

.seo-check-summary{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:10px}.seo-check-summary strong{font-size:20px;color:#233d53}.seo-check-list{list-style:none;padding:0;margin:0;display:grid;gap:8px}.seo-check-list li{display:grid;grid-template-columns:86px minmax(0,1fr);gap:8px;border-top:1px solid #dce3e9;padding-top:8px;overflow-wrap:anywhere}.seo-check-list li strong{display:block;color:#233d53}.seo-check-status{font-weight:650;font-size:11px;align-self:start}.seo-check-status[data-status=pass]{color:#17683a}.seo-check-status[data-status=review]{color:#86520a}.seo-check-status[data-status=info]{color:#52677a}.seo-link-panel ul{padding-left:20px;overflow-wrap:anywhere}.seo-link-panel li{margin-bottom:8px}
.media-storage{display:grid;gap:12px}.media-meters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:14px}.media-meter{min-width:0;border:1px solid #dce3e9;border-radius:6px;padding:12px;overflow-wrap:anywhere}.media-meter strong{display:block;font-size:18px}.media-meter progress{width:100%;height:12px;accent-color:#215c45}.media-meter[data-level=warning] progress,.media-meter[data-level=critical] progress{accent-color:#9c6200}.media-meter[data-level=blocked] progress{accent-color:#a32828}.media-toolbar{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin:18px 0 20px;flex-wrap:wrap}.media-search{flex:1;max-width:580px;min-width:min(100%,220px);margin:0}.media-search label{margin:0 0 5px}.media-search>div{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.media-search input{flex:1;width:auto;min-width:0;margin:0}.media-toolbar>[data-open-upload]{margin-left:auto;white-space:nowrap}.media-section{padding:16px;background:transparent;border:0;border-top:1px solid #dce3e9;border-radius:0;margin-bottom:16px}.media-section-heading{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:12px}.media-section-heading h2{font-size:18px;margin:0}.media-grid{column-width:180px;column-gap:12px}.media-card{display:inline-block;vertical-align:top;width:100%;break-inside:avoid;border:0;background:transparent;padding:0;margin:0 0 12px;min-width:0}.media-card>a{display:block;border-radius:9px;overflow:hidden;background:#e7edf2}.media-card>a:hover{box-shadow:0 0 0 2px #9eafbd}.media-card>a:focus-visible{outline:3px solid #245bb3;outline-offset:2px}.media-card img{display:block;width:100%;height:auto;max-width:100%}.media-pagination{margin-top:10px}.media-empty{margin:4px 0 8px}.media-dialog.media-upload-dialog{width:min(680px,94vw)}.media-dialog .required-mark{color:#b42318;font-weight:700}.media-dialog label>small{display:block;font-weight:400;color:#52677a;font-size:12px;line-height:1.4;margin-top:3px}.media-dialog [hidden]{display:none!important}.media-dialog button:disabled{cursor:not-allowed;opacity:.65}.media-dialog [data-upload-status]{margin:12px 0;padding:10px 12px;border-radius:5px;background:#f2f5f7;overflow-wrap:anywhere}.media-dialog [data-upload-status].warning{background:#fff9ed}.media-dialog [data-upload-status].success{background:#e5f2eb;color:#236044}.media-required-note{font-size:12px}@media(max-width:700px){.media-section{padding:12px 0}.media-grid{column-width:135px;column-gap:10px}.media-card{margin-bottom:10px}.media-search{max-width:none}.media-toolbar{gap:10px}}.media-dialog{box-sizing:border-box;width:min(1050px,94vw);max-width:94vw;max-height:90vh;overflow:auto;border:1px solid #cbd5df;border-radius:10px;padding:20px;color:#182d41;background:white}.media-dialog::backdrop{background:rgba(10,25,38,.65)}.attachment-grid{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:20px}.attachment-image{display:grid;place-items:center;background:#f2f5f7;min-width:0}.attachment-image img{width:100%;max-height:70vh;object-fit:contain}.attachment-details{min-width:0;overflow-wrap:anywhere}.attachment-details dl{font-size:13px;display:grid;grid-template-columns:1fr 1fr;gap:5px}.attachment-details dd{margin:0}.attachment-details form+form{margin-top:14px}@media(max-width:700px){.attachment-grid{grid-template-columns:minmax(0,1fr)}.attachment-image img{max-height:35vh}.media-dialog{padding:12px}}.seo-analysis{margin:12px 0;padding:10px 12px;border:1px solid #dce3e9;border-radius:5px;background:#f6f8fa;font-size:12px;color:#40566a;line-height:1.6}.seo-panel h3{margin:18px 0 6px}.seo-preview+.seo-preview{margin-top:10px}.seo-panel [data-social-preview]{margin-top:12px}
`;
export const sidebarIcon=(name)=>'<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+({left:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m7-11-3 3 3 3"/>',right:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16m-7-11 3 3-3 3"/>',home:'<path d="m3 10 9-7 9 7v10h-6v-6H9v6H3z"/>',documents:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',add:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8v8m-4-4h8"/>',review:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/>',account:'<circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',team:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v2"/>',media:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="15" cy="9" r="2"/><path d="m3 17 6-6 5 5 3-3 4 4"/>',chevron:'<path d="m7 10 5 5 5-5"/>'}[name]??'')+'</svg>';
const sidebarLink=(url,label,active,icon)=>'<a href="'+esc(url)+'"'+(active?' aria-current="page"':'')+' title="'+esc(label)+'" aria-label="'+esc(label)+'">'+sidebarIcon(icon)+'<span class="sidebar-link-label">'+esc(label)+'</span></a>';
const sidebarGroup=(label,icon,open,children)=>'<details class="sidebar-group"'+(open?' open':'')+'><summary aria-label="'+esc(label)+'" title="'+esc(label)+'">'+sidebarIcon(icon)+'<span class="sidebar-link-label">'+esc(label)+'</span><span class="sidebar-chevron">'+sidebarIcon('chevron')+'</span></summary><div class="sidebar-children">'+children+'</div></details>';
export function studioLayout(title,body,status=200,{actor,active='documents',breadcrumb='Editorial workspace',client=null,mediaImages=false,authoring=!!client,mediaConnect=false,editorMediaUpload=false}={}){
 const admin=actor?.role==='owner'||actor?.role==='admin';
 const nav=sidebarLink('/studio','Dashboard',active==='dashboard','home')+sidebarGroup('Publications','documents',['documents','create','reviews'].includes(active),sidebarLink('/studio/documents','All publications',active==='documents','documents')+(admin?sidebarLink('/studio/create','New publication',active==='create','add'):'')+sidebarLink('/studio/documents?status=in-review','Review queue',active==='reviews','review'))+(actor?sidebarLink('/studio/media','Media library',active==='media','media'):'')+(actor?sidebarGroup('Accounts','account',active==='accounts'||active==='staff-accounts',sidebarLink('/studio/accounts','My account',active==='accounts','account')+(actor.role==='owner'?sidebarLink('/studio/accounts?view=staff','Staff accounts',active==='staff-accounts','team'):'')):'');
 const adminNav=admin?'<span class="eyebrow nav-label">Administration</span>'+sidebarLink('/studio/media/storage','Storage & Usage',active==='storage','media'):'';
 const nonce=client?crypto.randomUUID().replaceAll('-',''):null;
 // Wrangler keep-names injects __name into functions serialized for the browser.
 // The helper only annotates function names; its browser-local identity equivalent avoids a server-scope dependency.
 const script=client?'<script nonce="'+nonce+'">(()=>{const __name=(target)=>target;('+client+')();})();</script>':'';
 const navigationControl=authoring?'<button type="button" class="sidebar-toggle navigation-toggle" hidden data-toggle-navigation aria-controls="studio-sidebar" aria-expanded="true" aria-label="Hide navigation" title="Hide navigation">'+sidebarIcon('left')+'</button>':'';
 const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+' | Rule &amp; Ratio Studio</title><style>'+css+'</style></head><body><a class="skip" href="#main">Skip to content</a><div class="shell'+(authoring?' authoring-shell':'')+'"><aside class="sidebar" id="studio-sidebar"><div class="sidebar-heading"><div class="sidebar-brand"><a class="brand" href="/studio">Rule <em>&amp;</em> Ratio</a><div class="eyebrow">Editorial Studio</div></div>'+navigationControl+'</div><nav aria-label="Studio navigation"><span class="eyebrow nav-label">Workspace</span>'+nav+adminNav+'</nav><div class="sidebar-footer">Independent Indian legal research.<br><a href="https://ruleandratio.in/" rel="noreferrer">Visit public website</a></div></aside><div class="workspace"><header class="topbar"><span class="context">'+esc(breadcrumb)+'</span><div class="actions"><strong><span class="private-dot"></span>Private staging</strong>'+(actor?'<a class="account-link" href="/studio/accounts" title="Your staff account">'+sidebarIcon('account')+'<span>'+esc(actor.role)+'</span></a>':'')+'<a href="/cdn-cgi/access/logout">Sign out</a></div></header><main class="main" id="main"><div class="eyebrow">Editorial workspace</div><h1>'+esc(title)+'</h1>'+body+'<footer class="footer">Rule &amp; Ratio · Private editorial workspace · Approval is not publication</footer></main></div></div>'+script+'</body></html>';
 return new Response(html,{status,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store, private','referrer-policy':'same-origin','x-content-type-options':'nosniff','x-frame-options':'DENY','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"+(mediaImages?"; img-src 'self'":"")+(nonce?"; script-src 'nonce-"+nonce+"'; connect-src "+(mediaConnect?"'self'":(editorMediaUpload?"'self' ":"")+"https://ruleandratio.in/rr-seo-catalogue.json"):"")}});
}
const timestamp=s=>Number.isSafeInteger(s)&&s>0?new Date(s*1000).toISOString().replace('T',' ').replace(/\.\d{3}Z$/,' UTC'):'—';
export function publicationBadge(p){
 const status=p?.status??'unverified',label=status==='verified'?'Published · verified':status==='earlier'?'Earlier revision verified':'Not verified';
 return '<span class="status '+(status==='verified'?'approved':'')+'" data-publication-status="'+esc(status)+'">'+esc(label)+'</span>';
}
export function publicationPanel(p,admin=false){
 const verified=p?.status==='verified',earlier=p?.status==='earlier';
 const fact=(k,v)=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>';
 const evidence=verified||earlier?'<p>'+ (verified?'The current approved revision was verified on the public website.':'A previous approval or revision was verified. The current revision has not been verified for publication.')+'</p><p><a class="button secondary" href="'+esc(p.url)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">'+(verified?'View live article':'View previously verified article URL')+'</a></p><dl class="meta-grid">'+fact('Verified deployment (UTC)',timestamp(p.deployedAt))+fact('Last verified (UTC)',timestamp(p.observedAt))+'</dl><p class="muted">Point-in-time observation, not a live availability check or first publication date.</p>':'<p class="muted">No matching verified production deployment receipt. This does not establish that the article is unpublished.</p>';
 const sourceLabel={standard:'Standard public release',featured:'Featured-image public release',inline:'Inline-media public release'}[p?.source]??'Public release';
 const lifecycle='<dl class="meta-grid"><div><dt>Release type</dt><dd>'+esc(verified||earlier?sourceLabel:'Not confirmed')+'</dd></div><div><dt>Staff receipt registration</dt><dd>'+esc(verified?'Verified receipt registered':earlier?'Earlier receipt registered':'Not confirmed')+'</dd></div><div><dt>Member catalogue</dt><dd>Not independently confirmed in Studio</dd></div></dl><p class="muted">A staff deployment receipt does not establish member catalogue synchronisation. Member-side confirmation requires a separate trusted check.</p>';
 const technical=admin&&(verified||earlier)?'<details class="technical"><summary>Deployment evidence</summary><dl class="meta-grid">'+fact('Receipt SHA-256',p.receiptHash)+fact('Original publication commit',p.mergeCommit)+fact('Observed deployment commit',p.deploymentCommit)+fact('Recorded (UTC)',timestamp(p.recordedAt))+'</dl></details>':'';
 return '<section class="publication-delivery"><h2>Public delivery</h2>'+publicationBadge(p)+evidence+lifecycle+technical+'</section>';
}
export function deploymentHistoryPanel(page,{id,admin,document,latest}){
 const fact=(k,v)=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>';
 const url='/studio/doc/'+encodeURIComponent(id)+'?view=history';
 const entries=page.items.map(p=>{
  if(p.status==='unverified')return '<li class="deployment-event"><p class="warning">Recorded observation could not be validated. No public link or technical evidence is displayed.</p></li>';
  const sameSnapshot=p.revision===document.current_revision_hash&&p.generation===document.generation&&p.editorialStatus===document.status&&p.reviewId===document.current_review_id;
  const current=sameSnapshot&&p.status==='verified';
  const newest=sameSnapshot&&latest?.receiptHash===p.receiptHash;
  const detail=admin?'<details class="technical"><summary>Deployment evidence</summary><dl class="meta-grid">'+fact('Release ID',p.releaseId)+fact('Deployment ID',p.deploymentId)+fact('Verified revision SHA-256',p.releaseRevision)+fact('Review ID',p.releaseReview)+fact('Release generation',p.releaseGeneration)+fact('Receipt SHA-256',p.receiptHash)+fact('Original publication commit',p.mergeCommit)+fact('Observed deployment commit',p.deploymentCommit)+fact('Recorded',timestamp(p.recordedAt))+'</dl></details>':'';
  return '<li class="deployment-event"><div class="heading-row"><strong>Production deployment verified</strong><span class="status '+(current?'approved':'')+'">'+(current?'Matches current approval':sameSnapshot?'Historical approval / revision':'Current binding not confirmed')+'</span></div>'+(newest?'<small class="muted">Latest recorded observation</small>':'')+'<dl class="meta-grid">'+fact('Verified deployment',timestamp(p.deployedAt))+fact('Observed at',timestamp(p.observedAt))+'</dl><p><a href="'+esc(p.url)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Previously verified public URL</a> <small class="muted">(current destination, not an archived copy)</small></p>'+detail+'</li>';
 }).join('');
 const nav='<div class="actions"><small>Deployment history page '+esc(page.page)+'</small>'+(page.page>1?link(url+'&deploymentPage='+(page.page-1),'Newer observations','button secondary'):'')+(page.hasOlder?link(url+'&deploymentPage='+(page.page+1),'Older observations','button secondary'):'')+'</div>';
 return '<section class="deployment-history"><h2>Publication and deployment history</h2><p class="muted">Standard, featured-only and inline public releases. Newest observation first. Each entry records an observation, not necessarily a new publication or current availability.</p>'+(entries?'<ol class="deployment-timeline">'+entries+'</ol>':'<p>No recorded observations'+(page.page>1?' on this page':'')+'.</p>')+nav+'</section>';
}
export function publicReleaseControls({id,publication,eligible,prepared,preparationForm,source='inline'}){
 const verified=publication.status==='verified',earlier=publication.status==='earlier';
 const step=(label,value)=>'<li><strong>'+esc(label)+'</strong><span>'+esc(value)+'</span></li>';
 const modeLabel={standard:'Standard public release',featured:'Featured-image public release',inline:'Inline public release'}[source]??'Public release';
 const steps='<ol class="release-readiness">'+step('1. Legal approval',eligible?'Current public approval recorded':'Not ready or not eligible')+step('2. Private manifest',verified?'Registered release':prepared?'Current manifest available':'Not confirmed')+step('3. Production deployment',verified?'Verified observation recorded':earlier?'Earlier approval verified':'Not verified')+step('4. Staff receipt',verified?'Registered and validated':earlier?'Earlier receipt recorded':'Not confirmed')+step('5. Member catalogue','Not independently confirmed')+'</ol>';
 let next;
 if(verified){
  const recovery=typeof publication.releaseId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(publication.releaseId)?'<details class="technical"><summary>Catalogue verification and recovery</summary><p>Run the following read-only check from the trusted operator checkout with the existing verification credentials. If already synced, do nothing. If eligible, review the output before explicitly authorizing a separate apply. If verification fails or conflicts, investigate before any write.</p><pre>'+esc('node scripts/public-member-catalogue-sync.mjs '+publication.releaseId+' --check')+'</pre><p>Do not repeat the publication, merge or receipt registration to recover an uncertain catalogue handoff.</p></details>':'';
  next='<p>This approved revision already has a verified production observation. No new release is necessary.</p><p>'+link('/studio/doc/'+id+'?view=history','View deployment history','button secondary')+'</p>'+recovery;
 }
 else if(earlier)next='<p class="warning">A previous release was verified. Updating or replacing an existing public article requires a separate controlled workflow; the current add-only transfer rejects existing article paths.</p><p>'+link('/studio/doc/'+id+'?view=history','View previous deployment','button secondary')+'</p>';
 else if(prepared)next='<p>'+(source==='standard'?'Continue with the existing private manifest and exact original candidate artifact; the manifest alone cannot recreate an authorized transfer.':'Continue with the existing private manifest. Local tooling must revalidate the approval, media, repository and deployment before any transfer.')+'</p><p>'+link('/studio/doc/'+id+'/contract?release='+encodeURIComponent(prepared.id),'Download current private manifest','button')+'</p><small>Prepared '+esc(timestamp(prepared.preparedAt))+'</small><details class="technical"><summary>Prepare another '+(source==='standard'?'candidate':'private manifest')+'</summary>'+preparationForm+'</details>';
 else if(eligible)next='<p>Prepare the '+(source==='standard'?'public candidate and bound private manifest':'private manifest')+', then complete the guarded local release workflow. No public transfer occurs here.</p>'+preparationForm;
 else next='<p>A non-synthetic, current explicitly public-approved revision, active reviewer and compatible release identity are required.</p>';
 return '<section class="publication-controls"><h2>Publication control</h2><p class="muted">'+esc(modeLabel)+' · Readiness is advisory, not transfer authorization.</p>'+steps+next+'<p class="muted">Local package preparation, public PR authorization, CI, merge and production verification remain separate safeguards.</p></section>';
}
export function inlineReleaseControls(options){return publicReleaseControls({...options,source:'inline'})}
export function documentRows(rows,publications=new Map()){
 return '<div class="doc-list"><div class="doc-row doc-head" aria-hidden="true"><span>Title</span><span>Type</span><span>Editorial / public delivery</span><span>Updated (UTC)</span></div>'+ (rows.map(d=>'<div class="doc-row"><div class="doc-title">'+link('/studio/doc/'+d.id,d.title||d.id)+'</div><span>'+esc(kindNames[d.kind]??d.kind)+'</span><span class="publication-status-stack">'+state(d.status)+publicationBadge(publications.get(d.id))+'</span><span class="doc-date">'+esc(date(d.updated_at))+'</span></div>').join('')||'<p class="empty">No matching publications.</p>')+'</div>';
}
export function documentTabs(id,selected,allowed){
 const names={overview:'Overview',edit:'Edit content',review:'Legal review',release:'Release preparation',history:'History',settings:'Settings'};
 return '<nav class="tabs" aria-label="Publication sections">'+allowed.map(v=>navLink('/studio/doc/'+id+(v==='overview'?'':'?view='+v),names[v],v===selected)).join('')+'</nav>';
}
