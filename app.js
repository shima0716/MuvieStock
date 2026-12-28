const B=Mediabunny,$=id=>document.getElementById(id),say=t=>$('msg').textContent=t
let clips=[],parts=[],file,url,token,model
const clock=s=>[Math.floor(s/3600)||null,Math.floor(s/60)%60,Math.floor(s%60)].filter(x=>x!==null).map(x=>String(x).padStart(2,'0')).join(':')
const day=d=>d.toLocaleDateString('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit'})
const current=()=>parts[+$('part').value]
function reset(){
 URL.revokeObjectURL(url);file=null;$('result').replaceChildren();$('send').disabled=true
}
async function work(fn){
 let lock
 for(const id of ['setup','part','merge','send','login','privacy','title','desc'])$(id).disabled=true
 $('bar').hidden=false;$('bar').value=0
 try{lock=await navigator.wakeLock?.request('screen').catch(()=>null);await fn()}
 catch(e){console.error(e);say('処理を停止しました。'+e.message)}
 finally{
 lock?.release();$('bar').hidden=true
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
 return {input,v,a,date:date?.getFullYear()>1904?date:null,duration,f,thumb,label:''}
 }catch(e){input.dispose();throw e}
}
for(const id of ['files','single','disk']){
 const picker=$(id)
 if(!picker)continue
 picker.onchange=()=>{
 const selected=Array.from(picker.files)
 if(!selected.length)return
 picker.value=''
 const notice=$('notice')||$('msg')
 notice.textContent='動画を確認中…'
 return work(async()=>{
 const added=[]
 try{
 for(const f of selected){
 notice.textContent=(added.length+1)+' / '+selected.length+' 本目を確認中…'
 added.push(await readClip(f))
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
 c.thumb.style.width='64px';row.append(c.thumb,(c.date?day(c.date):'日付不明')+' ・ '+clock(c.duration)+'　'+c.f.name);$('list').append(row)
 }
 $('total').textContent=clips.length+' 本 ・ '+clock(clips.reduce((n,c)=>n+c.duration,0))
 group();say('書き出すパートを確認してください。')
 notice.textContent=clips.length+'本を読み込みました。続けて追加するか、下の「このパートを結合」を押してください。'
 void thumbnails(added)
 })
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
 if(!p||p.time+c.duration>+$('limit').value){
 p={time:0,items:[],title:(c.date?day(c.date):'思い出')+' ｜ Part '+(parts.length+1),desc:''};parts.push(p)
 }
 p.desc+=(p.items.length?'\n':'')+clock(p.time)+'  '+(c.date?day(c.date):c.f.name.replace(/[<>]/g,''))+' '+c.label
 p.items.push(c);p.time+=c.duration
 }
 parts.forEach((p,i)=>$('part').add(new Option('Part '+(i+1)+' ・ '+p.items.length+'本 ・ '+clock(p.time),i)))
 showPart()
}
function showPart(){reset();$('title').value=current()?.title||'';$('desc').value=current()?.desc||''}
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
 const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720
 const ctx=canvas.getContext('2d',{alpha:false})
 const video=new B.CanvasSource(canvas,{codec:'avc',bitrate:4000000})
 out.addVideoTrack(video)
 const rate=48000
 const codec=await B.canEncodeAudio('aac',{sampleRate:rate,numberOfChannels:2,bitrate:128000})?'aac':'opus'
 const audio=new B.AudioBufferSource({codec,bitrate:128000})
 out.addAudioTrack(audio)
 await out.start()
 let offset=0,written=0
 for(const c of p.items){
 say('結合中　'+c.f.name)
 const frames=new B.CanvasSink(c.v,{width:1280,height:720,fit:'contain',poolSize:2})
 const iterator=c.a?new B.AudioBufferSink(c.a).buffers():null
 let next=await iterator?.next(),seen=false,heard=false
 async function sound(end){
 while(written<end){
 const length=Math.min(8192,end-written)
 const buf=new AudioBuffer({numberOfChannels:2,length,sampleRate:rate})
 let i=0
 while(i<length&&next&&!next.done){
 const {buffer:b,timestamp:t}=next.value
 const start=Math.round((offset+t)*rate),stop=start+Math.round(b.duration*rate)
 if(written+i>=stop){next=await iterator.next();continue}
 if(written+i<start){i=start-written;continue}
 heard=true
 const l=b.getChannelData(0),r=b.getChannelData(b.numberOfChannels>1?1:0)
 const left=buf.getChannelData(0),right=buf.getChannelData(1)
 for(;i<length&&written+i<stop;i++){
 const j=Math.floor((written+i-start)*b.sampleRate/rate)
 left[i]=l[j]||0;right[i]=r[j]||0
 }
 }
 await audio.add(buf);written+=length
 }
 }
 for await(const frame of frames.canvases()){
 const t=offset+Math.max(0,frame.timestamp)
 await sound(Math.round(t*rate))
 ctx.fillStyle='black';ctx.fillRect(0,0,1280,720);ctx.drawImage(frame.canvas,0,0)
 await video.add(t,frame.duration);seen=true;$('bar').value=t/p.time
 }
 offset+=c.duration;await sound(Math.round(offset*rate));await iterator?.return()
 if(!seen||(c.a&&!heard))throw Error(c.f.name+' の映像または音声を復号できません。')
 }
 await out.finalize();await stream.close()
 return await handle.getFile()
 }catch(e){await stream.abort().catch(()=>{});throw e}
}
$('merge').onclick=()=>work(async()=>{
 reset()
 const p=current()
 if(p.time>43200)throw Error('12時間を超えています。')
 if(!navigator.locks)throw Error('ブラウザを更新してください。')
 file=await navigator.locks.request('moviestock',()=>render(p))
 url=URL.createObjectURL(file)
 $('result').innerHTML='<video playsinline controls></video><a download="MovieStock.mp4">MP4 を保存</a><button class="wide">一時ファイルを削除</button>'
 $('result').children[0].src=$('result').children[1].href=url
 $('result').lastChild.onclick=()=>work(async()=>{reset();await (await navigator.storage.getDirectory()).removeEntry('moviestock.mp4');say('削除しました。')})
 say('結合完了 ・ '+(file.size/1e6).toFixed(1)+' MB　映像と音声をご確認ください。')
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
 say('画像認識モデルを準備中…')
 if(!window.tf)await script('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js')
 if(!window.mobilenet)await script('https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js')
 model??=await mobilenet.load()
 const labels=[[/seashore|sandbar|coral reef/i,'海辺'],[/mountain|alp |volcano/i,'山'],[/lakeside/i,'湖畔'],[/cat,|tabby|persian cat/i,'猫'],[/retriever|terrier|poodle|husky|chihuahua/i,'犬'],[/pizza|burger|ice cream|hot pot|guacamole/i,'食事'],[/sports car|limousine|convertible/i,'車'],[/train|locomotive/i,'電車'],[/airliner/i,'飛行機'],[/castle/i,'お城'],[/flower|daisy/i,'花'],[/waterfall|fountain/i,'水辺']]
 for(const c of clips){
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
 method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-Upload-Content-Length':String(blob.size),'X-Upload-Content-Type':'video/mp4'},body:JSON.stringify(metadata)})
 const location=start.headers.get('Location')
 if(!start.ok||!location)throw Error('投稿開始エラー '+start.status+'　Google連携・API設定と利用枠を確認してください。')
 let pos=0,probe=false,tries=0
 while(tries<5){
 const end=Math.min(pos+8388608,blob.size)
 let res
 try{
 res=await fetch(location,{method:'PUT',headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+(probe?'*':pos+'-'+(end-1))+'/'+blob.size},body:probe?null:blob.slice(pos,end)})
 }catch{}
 if(!res||res.status>=500){probe=true;await new Promise(r=>setTimeout(r,1000*2**tries++));continue}
 if(res.status===308){
 const next=Number(res.headers.get('Range')?.split('-')[1]??-1)+1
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
 say('送信中…')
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
