import {ships,capacity,crates} from "./hold.js?v=117";
const check=value=>{if(!value)throw Error("Invalid HaulDeck backup")};
const safeId=value=>typeof value==="string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value) && !(value in Object.prototype);
function validateList(list) {
  check(Array.isArray(list) && list.length<=5000);
  check(new Set(list.map(v=>v.id)).size===list.length);
  for(const v of list)check(safeId(v.id));
}
export function readBackup(text){
  check(text.length<=20_000_000);
  const data=JSON.parse(text);
  check(data.schemaVersion===2);
  validateList(data.sessions);
  for(const s of data.sessions){
    check(typeof s.name==="string" && ["active","archived"].includes(s.status));
    check(!s.ship || Object.hasOwn(ships,s.ship));
    if(s.ship)s.shipCapacityScu=capacity(s.ship);
    for(const zones of [s.zones,s.manualZones||[]]){
      validateList(zones);
      for(const z of zones)check(/^#[a-fA-F0-9]{6}$/.test(z.color) && Number.isSafeInteger(z.sortOrder));
    }
    validateList(s.contracts);
    validateList(s.contracts.flatMap(c=>c.items));
    for(const c of s.contracts){
      check(typeof c.pickupLocation==="string" && c.items.length);
      check(c.rewardAuec==null || Number.isFinite(c.rewardAuec));
      for(const item of c.items){
        check([item.quantityScu,item.loadedScu,item.unloadedScu].every(Number.isSafeInteger));
        check(item.quantityScu>0&&item.quantityScu>=item.loadedScu&&item.loadedScu>=item.unloadedScu&&item.unloadedScu>=0);
        check(typeof item.dropoffLocation==="string" && typeof item.commodity==="string");
        check((item.assignedZoneIds||[]).every(safeId));
      }
    }
    const cells=new Set();
    for(const b of s.pins||[]){
      const [w,d,h]=ships[s.ship][1][b.bay];
      check([b.bay,b.x,b.y,b.z,b.w,b.d,b.h].every(Number.isInteger));
      check(b.x>=0&&b.y>=0&&b.z>=0&&b.x+b.w<=w&&b.y+b.d<=d&&b.z+b.h<=h);
      check(crates.some(([n,a,c,k])=>n===b.size&&k===b.h&&((a===b.w&&c===b.d)||(a===b.d&&c===b.w))));
      for(let x=b.x;x<b.x+b.w;x++)for(let y=b.y;y<b.y+b.d;y++)for(let z=b.z;z<b.z+b.h;z++){
        const key=[b.bay,x,y,z].join("/");
        check(!cells.has(key));cells.add(key);
      }
    }
    if(s.log)check(Array.isArray(s.log)&&s.log.every(v=>Number.isFinite(v.time)&&Number.isSafeInteger(v.aboard)));
  }
  for(const v of data.extraLocations||[])check(typeof v.name==="string"&&typeof v.system==="string"&&v.aliases.every(a=>typeof a==="string"));
  for(const v of data.extraCommodities||[])check(typeof v==="string");
  return data;
}
