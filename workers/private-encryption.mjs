function identityBase64(bytes) {
  let binary='';
  for(let offset=0;offset<bytes.length;offset+=8192)binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
  return btoa(binary);
}

export async function identityCrypt(key,context,input,encrypt) {
  const bytes=encrypt?input:Uint8Array.from(atob(input),char=>char.charCodeAt(0));
  const iv=encrypt?crypto.getRandomValues(new Uint8Array(12)):bytes.slice(0,12);
  const method=encrypt?'encrypt':'decrypt';
  const result=new Uint8Array(await crypto.subtle[method](
    {name:'AES-GCM',iv,additionalData:new TextEncoder().encode(context)},key,encrypt?bytes:bytes.slice(12)
  ));
  if(!encrypt)return identityBase64(result);
  const output=new Uint8Array(12+result.length);
  output.set(iv);
  output.set(result,12);
  return identityBase64(output);
}
