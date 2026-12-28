let disk
onmessage=async({data:m})=>{
 try{
  if(m.handle){
   disk=await m.handle.createSyncAccessHandle()
   disk.truncate(0)
  }else if(m.close){
   disk.flush()
   disk.close()
  }else if(disk.write(m.data,{at:m.position})!==m.data.byteLength){
   throw Error('空き容量を確認してください。')
  }
  postMessage(null)
 }catch(e){postMessage(e.message)}
}
