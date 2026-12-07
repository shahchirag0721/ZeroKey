import { useState } from 'react';
import { FileArchive, FileSpreadsheet } from 'lucide-react';
import { getImportLogo } from '@/lib/importSourceLogos';
export default function ImportSourceLogo({ id, label }: { id:string; label:string }) {
  const [failed,setFailed]=useState(false);
  const src=getImportLogo(id);
  return <span className="zk-import-source-logo" title={!src||failed?'File source — verified product logo unavailable':label}>
    {src&&!failed?<img src={src} alt="" width={30} height={30} loading="lazy" decoding="async" onError={()=>setFailed(true)}/>:id==='generic_csv'?<FileSpreadsheet size={21} aria-hidden="true"/>:<FileArchive size={21} aria-hidden="true"/>}
  </span>;
}
