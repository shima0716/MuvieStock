const B=Mediabunny,$=id=>document.getElementById(id),say=t=>$('msg').textContent=t
let clips=[],parts=[],file,url,token,model
const clock=s=>[Math.floor(s/3600)||null,Math.floor(s/60)%60,Math.floor(s%60)].filter(x=>x!==null).map(x=>String(x).padStart(2,'0')).join(':')
const day=d=>d.toLocaleDateString('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit'})
const current=()=>parts[+$('part').value]
function reset(){
 URL.revokeObjectURL(url);file=null;$('result').replaceChildren();$('send').disabled=true
}
let timer,started,lastAdvance,previous
function tick(){
 const bar=$('bar'),now=Date.now(),elapsed=(now-started)/1000
 if(previous!==bar.value){lastAdvance=now;previous=bar.value}
 const waiting=now-lastAdvance>15000
 const eta=elapsed*(1-bar.value)/bar.value
 $('timing').textContent='経過 '+clock(elapsed)+' ・ '+(waiting?'15秒以上進捗の更新がありません':bar.value>0&&bar.value<1&&elapsed>=2?'残り約 '+clock(Math.ceil(eta)):'残り時間は未確定')
 if(bar.value===1)$('timing').textContent='所要時間 '+clock(elapsed)
 if(bar.hasAttribute('value')&&!$('activity').classList.contains('loading'))$('timing').textContent+=' ・ '+Math.floor(bar.value*100)+'%'
}
function batchProgress(done,total,name=''){
 $('count').textContent=done+' / '+total+' 本完了'
 $('percent').textContent=Math.floor(100*done/total)+'%'
 $('filename').textContent=name
 $('bar').value=done/total
 tick()
}
function begin(message,total){
 $('activity').classList.toggle('loading',!!total)
 $('filename').textContent=''
 document.getElementById("hideWait").hidden=!message.startsWith('iPhone')
 clearInterval(timer);started=lastAdvance=Date.now();previous=0
 $('stage').textContent=message;$('activity').hidden=false;$('bar').removeAttribute('value')
 if(total)batchProgress(0,total)
 tick();timer=setInterval(tick,500)
}
function finish(){clearInterval(timer);$('activity').hidden=true}
$('hideWait').onclick=finish
async function work(fn,message='準備中…',total=0){
 let lock
 for(const id of ['setup','part','merge','send','login','privacy','title','desc'])$(id).disabled=true
 begin(message,total)
 try{lock=await navigator.wakeLock?.request('screen').catch(()=>null);await fn()}
 catch(e){console.error(e);say('処理を停止しました。'+e.message)}
 finally{
 lock?.release();finish()
 for(const id of ['setup','login','privacy','title','desc'])$(id).disabled=false
 $('part').disabled=$('merge').disabled=$('ai').disabled=!parts.length
 $('send').disabled=!(file&&token)
 }
}
async function readClip(f){
 const input=new B.Input({source:new B.BlobSource(f),formats:B.ALL_FORMATS})
 try{
 const v=await input.getPrimaryVideoTrack(),a=await input.getPrimaryAudioTrack(),duration=await input.computeDuration()
 if(!v||!(duration>0&&isFinite(duration)))throw Error('動画の長さを取得できません。')
 const date=(await input.getMetadataTags().catch(()=>({}))).date || await movieDate(f).catch(()=>null)
 const thumb=document.createElement('canvas');thumb.width=96;thumb.height=72
 let key=null,vc,ac
 try{
 vc=await v.getDecoderConfig();ac=a?await a.getDecoderConfig():null
 if(vc&&['avc','hevc'].includes(v.codec)&&(!a||a.codec==='aac'&&ac)&&!(await v.hasHighDynamicRange())&&(await input.getTracks()).length===(a?2:1)){
 const signature=config=>config&&[config,Array.from(new Uint8Array(config.description||[]))]
 key=JSON.stringify([v.rotation,v.displayWidth,v.displayHeight,signature(vc),signature(ac)])
 }
 }catch{}
 return {input,v,a,key,vc,ac,date:date?.getFullYear()>1904?date:null,duration,f,thumb,label:''}
 }catch(e){input.dispose();throw e}
}
for(const id of ['files','single','disk']){
 const picker=$(id)
 if(!picker)continue
 picker.onclick=()=>begin('iPhoneで選択・準備中 ｜ 受け渡し待ち')
 picker.oncancel=finish
 picker.onchange=()=>{
 const selected=Array.from(picker.files)
 if(!selected.length)return finish()
 picker.value=''
 const notice=$('notice')||$('msg')
 notice.textContent=''
 return work(async()=>{
 const added=[]
 try{
 for(const f of selected){
 batchProgress(added.length,selected.length,f.name)
 added.push(await readClip(f))
 if(added.length<selected.length)batchProgress(added.length,selected.length)
 }
 }catch(e){
 added.forEach(c=>c.input.dispose())
 notice.textContent=selected[added.length].name+' を読み込めません。選択前の一覧を保持しました。'
 throw e
 }
 if(id==='files'){
 clips.forEach(c=>c.input.dispose());clips=[]
 }
 clips.push(...added)
 $('list').replaceChildren()
 clips.sort((x,y)=>(x.date||Infinity)-(y.date||Infinity)||x.f.lastModified-y.f.lastModified)
 for(const c of clips){
 const row=document.createElement('div');row.className='row'
 c.thumb.style.width='64px';row.append(c.thumb,(c.date?day(c.date):'日付不明')+' ・ '+clock(c.duration)+' ・ '+c.v.displayWidth+'×'+c.v.displayHeight+'　'+c.f.name);$('list').append(row)
 }
 $('total').textContent=clips.length+' 本 ・ '+clock(clips.reduce((n,c)=>n+c.duration,0))
 group();say('書き出すパートを確認してください。')
 notice.textContent=selected.length+'本の読み込み完了（100%）。一覧は合計'+clips.length+'本です。'
 $('stage').textContent='読み込み完了'
 batchProgress(selected.length,selected.length)
 void thumbnails(added)
 await new Promise(resolve=>setTimeout(resolve,650))
 },'動画を読み込み中',selected.length)
 }
}
async function thumbnails(items){
 for(const {input,v,thumb,duration} of items){
 if(input.disposed)continue
 try{
 const frame=await new B.CanvasSink(v,{width:96,height:72,fit:'cover'}).getCanvas(duration*.5)
 if(frame)thumb.getContext('2d').drawImage(frame.canvas,0,0)
 }catch{}
 }
}
function group(){
 parts=[];$('part').replaceChildren()
 for(const c of clips){
 let p=parts.at(-1)
 if(!p||!c.key||p.items[0].key!==c.key||p.time+c.duration>+$('limit').value){
 p={time:0,items:[],title:(c.date?day(c.date):'思い出')+' ｜ Part '+(parts.length+1),desc:''};parts.push(p)
 }
 p.desc+=(p.items.length?'\n':'')+clock(p.time)+'  '+(c.date?day(c.date):c.f.name.replace(/[<>]/g,''))+' '+c.label
 p.items.push(c);p.time+=c.duration
 }
 parts.forEach((p,i)=>$('part').add(new Option('Part '+(i+1)+' ・ '+p.items.length+'本 ・ '+clock(p.time),i)))
 showPart()
}
function showPart(){
 reset()
 const p=current(),single=p?.items.length===1
 $('merge').textContent=single?'元ファイルを使う':'このパートを結合'
 $('plan').textContent=p?parts.length+'パート中 '+(Number($('part').value)+1)+' 番目 ・ '+(single?'1本のため変換不要':p.items.length+'本を無変換で結合')+' ・ 約 '+(p.items.reduce((n,c)=>n+c.f.size,0)/1e6).toFixed(1)+' MB。保存・投稿はパートごとに行います。':''
 $('title').value=current()?.title||'';$('desc').value=current()?.desc||''}
$('part').onchange=showPart;$('limit').onchange=group
for(const id of ['title','desc'])$(id).oninput=()=>{if(current())current()[id]=$(id).value}
$('copy').onclick=()=>navigator.clipboard.writeText($('desc').value).then(()=>say('コピーしました。'),()=>$('desc').select())

async function render(p){
 const root=await navigator.storage.getDirectory()
 const handle=await root.getFileHandle('moviestock.mp4',{create:true})
 const stream=handle.createWritable?await handle.createWritable():await workerStream(handle)
 try{
 const target=new B.StreamTarget(new WritableStream({write:({position,data})=>stream.write({type:'write',position,data})}),{chunked:true})
 const out=new B.Output({format:new B.Mp4OutputFormat({fastStart:false}),target})
 const first=p.items[0]
 const video=new B.EncodedVideoPacketSource(first.v.codec)
 out.addVideoTrack(video,{rotation:first.v.rotation})
 const audio=first.a?new B.EncodedAudioPacketSource(first.a.codec):null
 if(audio)out.addAudioTrack(audio)
 await out.start()
 let offset=0,bytes=0
 const total=p.items.reduce((sum,c)=>sum+c.f.size,0)
 for(const [index,c] of p.items.entries()){
 $('stage').textContent='無変換で結合中 '+(index+1)+' / '+p.items.length+' 本 ・ '+c.f.name
 const frames=new B.EncodedPacketSink(c.v).packets()
 const sounds=audio?new B.EncodedPacketSink(c.a).packets():null
 let frame=await frames.next(),sound=await sounds?.next()
 if(frame.done||frame.value.type!=='key'||sound?.done)throw Error('この動画は無変換で結合できません。1本ずつ選択してください。')
 while(!frame.done||sound&&!sound.done){
 const isVideo=!frame.done&&(!sound||sound.done||frame.value.timestamp<=sound.value.timestamp)
 const packet=(isVideo?frame:sound).value
 // AAC encoder priming may precede the playable timeline.
 if(!isVideo&&packet.timestamp+packet.duration<=0.000001){sound=await sounds.next();continue}
 const source=isVideo?video:audio
 await source.add(packet.clone({timestamp:offset+Math.max(0,packet.timestamp)}),{decoderConfig:isVideo?c.vc:c.ac})
 bytes+=packet.data.byteLength
 $('bar').value=Math.min(.99,bytes/total)
 if(isVideo)frame=await frames.next()
 else sound=await sounds.next()
 }
 offset+=c.duration
 }
 $('stage').textContent='MP4の保存を完了しています…'
 await out.finalize();await stream.close()
 return await handle.getFile()
 }catch(e){await stream.abort().catch(()=>{});throw e}
}
$('merge').onclick=()=>work(async()=>{
 reset()
 const p=current()
 if(p.time>43200)throw Error('12時間を超えています。')
 const single=p.items.length===1
 if(!single&&!navigator.locks)throw Error('ブラウザを更新してください。')
 file=single?p.items[0].f:await navigator.locks.request('moviestock',()=>render(p))
 url=URL.createObjectURL(file)
 $('result').innerHTML='<video playsinline controls></video><a download="MovieStock.mp4">MP4 を保存</a><button class="wide">一時ファイルを削除</button>'
 $('result').children[0].src=$('result').children[1].href=url
 if(single){
 const link=$('result').children[1]
 link.download=file.name;link.textContent='元ファイルを保存'
 $('result').lastChild.remove()
 }else $('result').lastChild.onclick=()=>work(async()=>{reset();await (await navigator.storage.getDirectory()).removeEntry('moviestock.mp4');say('削除しました。')})
 say((single?'元ファイルを選択済み ・ ':'結合完了 ・ ')+(file.size/1e6).toFixed(1)+' MB　映像と音声をご確認ください。')
})

async function movieDate(f){
 let pos=0
 for(let i=0;i<1000&&pos+16<=f.size;i++){
 const data=new DataView(await f.slice(pos,pos+32).arrayBuffer())
 let size=data.getUint32(0)
 const type=data.getUint32(4),head=size===1?16:8
 if(size===1)size=Number(data.getBigUint64(8))
 if(size<head)return
 if(type===0x6d766864&&data.byteLength>=head+12){
 const seconds=data.getUint8(head)?Number(data.getBigUint64(head+4)):data.getUint32(head+4)
 if(seconds>0)return new Date((seconds-2082844800)*1000)
 return
 }
 pos+=type===0x6d6f6f76?head:size
 }
}
const script=src=>new Promise((resolve,reject)=>{
 const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=()=>reject(Error('外部ライブラリを取得できません。'));document.head.append(s)
})
$('ai').onclick=()=>work(async()=>{
 if(!confirm('画像認識モデルをダウンロードします。見出しと編集内容を再生成しますか？'))return
 $('stage').textContent='画像認識モデルを準備中…'
 if(!window.tf)await script('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js')
 if(!window.mobilenet)await script('https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js')
 model??=await mobilenet.load()
 const labels=[[/seashore|sandbar|coral reef/i,'海辺'],[/mountain|alp |volcano/i,'山'],[/lakeside/i,'湖畔'],[/cat,|tabby|persian cat/i,'猫'],[/retriever|terrier|poodle|husky|chihuahua/i,'犬'],[/pizza|burger|ice cream|hot pot|guacamole/i,'食事'],[/sports car|limousine|convertible/i,'車'],[/train|locomotive/i,'電車'],[/airliner/i,'飛行機'],[/castle/i,'お城'],[/flower|daisy/i,'花'],[/waterfall|fountain/i,'水辺']]
 for(const c of clips){
 $('stage').textContent='画像を解析中 ・ '+c.f.name
 const votes={}
 const sink=new B.CanvasSink(c.v,{width:224,height:224,fit:'cover'})
 for(const ratio of [.1,.5,.9]){
 const frame=await sink.getCanvas(c.duration*ratio)
 if(!frame)continue
 const img=document.createElement('canvas');img.width=img.height=224;img.getContext('2d').drawImage(frame.canvas,0,0)
 const [best]=await model.classify(img)
 const name=labels.find(([re])=>re.test(best.className))?.[1]
 if(name&&best.probability>.25)votes[name]=(votes[name]||0)+1
 }
 c.label=Object.keys(votes).find(k=>votes[k]>=2)||''
 $('bar').value=(clips.indexOf(c)+1)/clips.length
 }
 group();say('推定完了。判定が難しい動画は見出しを省略しました。')
})
$('client').value=localStorage.clientId||''
$('login').onclick=async()=>{
 try{
 token=null;$('send').disabled=true
 const id=$('client').value.trim()
 if(!id.endsWith('.apps.googleusercontent.com')){$('client').parentElement.open=true;throw Error('ウェブ用クライアント ID を設定してください。')}
 localStorage.clientId=id
 if(!window.google){await script('https://accounts.google.com/gsi/client');say('準備完了。もう一度アカウントを選択してください。');return}
 google.accounts.oauth2.initTokenClient({client_id:id,scope:'https://www.googleapis.com/auth/youtube.upload openid email',prompt:'select_account',callback:async r=>{
 try{
 if(!r.access_token)throw Error('ログインできませんでした。')
 const info=await fetch('https://www.googleapis.com/oauth2/v3/userinfo',{headers:{Authorization:'Bearer '+r.access_token}})
 if(!info.ok)throw Error('アカウントを確認できません。')
 $('login').textContent=(await info.json()).email
 token=r.access_token;$('send').disabled=!file;say('連携しました。投稿先をご確認ください。')
 }catch(e){say(e.message)}
 }}).requestAccessToken()
 }catch(e){say(e.message)}
}
function historyList(){
 $('history').replaceChildren()
 for(const id of JSON.parse(localStorage.posts||'[]')){
 const a=document.createElement('a');a.href='https://youtu.be/'+id;a.textContent=id;a.target='_blank';$('history').append(a)
 }
}
historyList()
async function upload(blob,metadata){
 const start=await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',{
 method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-Upload-Content-Length':String(blob.size),'X-Upload-Content-Type':(blob.type||'video/mp4')},body:JSON.stringify(metadata)})
 const location=start.headers.get('Location')
 if(!start.ok||!location)throw Error('投稿開始エラー '+start.status+'　Google連携・API設定と利用枠を確認してください。')
 let pos=0,probe=false,tries=0
 while(tries<5){
 const end=Math.min(pos+8388608,blob.size)
 let res
 try{
 res=await fetch(location,{method:'PUT',headers:{'Content-Type':(blob.type||'video/mp4'),'Content-Range':'bytes '+(probe?'*':pos+'-'+(end-1))+'/'+blob.size},body:probe?null:blob.slice(pos,end)})
 }catch{}
 if(!res||res.status>=500){$('stage').textContent='通信を再試行中…';probe=true;await new Promise(r=>setTimeout(r,1000*2**tries++));continue}
 if(res.status===308){
 const next=Number(res.headers.get('Range')?.split('-')[1]??-1)+1
 $('stage').textContent='YouTubeへ送信中 ・ '+(next/1e6).toFixed(1)+' / '+(blob.size/1e6).toFixed(1)+' MB'
 tries=next>pos?0:tries+1;pos=next;probe=false;$('bar').value=pos/blob.size;continue
 }
 if(!res.ok)throw Error('投稿エラー '+res.status)
 return (await res.json()).id
 }
 throw Error('送信状況を確認できません。再投稿の前にYouTubeを確認してください。')
}
$('send').onclick=()=>work(async()=>{
 const {title,desc}=current()
 if(!title.trim()||/[<>]/.test(title+desc)||new Blob([desc]).size>5000)throw Error('タイトル・概要欄の長さや記号を確認してください。')
 const privacy=$('privacy')
 if(!confirm($('login').textContent+' に「'+title+'」を'+privacy.selectedOptions[0].text+'で投稿しますか？'))return
 $('stage').textContent='YouTubeへ送信中…';say('送信中…')
 const id=await upload(file,{snippet:{title,description:desc},status:{privacyStatus:privacy.value}})
 if(!id)throw Error('YouTubeで投稿結果をご確認ください。')
 localStorage.posts=JSON.stringify([id,...JSON.parse(localStorage.posts||'[]')]);historyList()
 $('history').parentElement.open=true;say('送信完了。履歴からYouTubeの処理状況をご確認ください。')
})

// Older Safari versions expose synchronous OPFS writes only in dedicated workers.
async function workerStream(handle){
 const worker=new Worker('storage.js')
 const call=data=>new Promise((resolve,reject)=>{
 worker.onerror=e=>reject(Error(e.message))
 worker.onmessage=e=>e.data?reject(Error(e.data)):resolve()
 worker.postMessage(data)
 })
 try{await call({handle})}catch(e){worker.terminate();throw e}
 return {
 write:({position,data})=>call({position,data}),
 close:async()=>{await call({close:true});worker.terminate()},
 abort:async()=>{worker.terminate()}
 }
}
