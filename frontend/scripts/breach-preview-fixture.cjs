// Fictional preview records only. No controller, account or network is loaded.
module.exports = {
  loaded:true, loading:false, error:'', provider:'local-fallback', loadedAt:'2026-09-13T10:00:00Z', busy:null,
  emails:Array.from({length:8},(_,i)=>({id:'example-'+i,email:'example-'+i+'@example.invalid',breaches:i===0?2:0,status:'monitored',lastCheckedAt:i%3?'2026-09-13T09:00:00Z':null})),
  incidents:[{id:'example-incident',email:'example-0@example.invalid',breach:'Example service report',sourceDomain:'example.invalid',breachDate:'2025-01-01',severity:'high',leakedData:['Email addresses','Passwords'],action:'review',isResolved:false}],
  archive:[{id:'example-archive',name:'Example background record',date:'2025',affected:'Example reference',description:'Fictional catalog entry for layout verification.',dataTypes:['Email addresses']}],
  newEmail:'',onEmail(){},onAdd(){},onRefresh(){},onScan(){},onScanEmail(){},onRemove(){},onResolve(){},onSecurity(){},onRegistry(){},
};
