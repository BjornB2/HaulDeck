import test from "node:test";
import assert from "node:assert/strict";
import {initLink} from "../assets/link.js";

test("Safari reload uses the rotated tab key even when the automatic popup is blocked",async t=>{
  const ip="192.168.1.15",token="a".repeat(64),next="b".repeat(64);
  const fields={},listeners={},sent=[];
  const dialog={setAttribute(){},addEventListener(){},showModal(){this.open=true},
    querySelector(selector){return fields[selector.slice(6,-1)]??={value:""}}};
  const popup={location:{replace(){}},close(){},postMessage(){}};
  let saved=JSON.stringify({ip,token}),channel,blocked=true;
  const mocks={
    document:{createElement:()=>dialog,body:{append(){}}},
    location:{protocol:"https:",hash:""},
    localStorage:{getItem:()=>null},
    fetch:async()=>{throw new TypeError("LAN fetch blocked")},
    navigator:{userAgent:"Safari"},
    window:{open:()=>blocked?null:popup,addEventListener(k,f){listeners[k]=f},removeEventListener(k){delete listeners[k]}},
    sessionStorage:{getItem:()=>saved,setItem(k,v){saved=v},removeItem(){saved=null}},
    RTCPeerConnection:class{
      close(){}
      createDataChannel(label){return channel={label,send:v=>sent.push(v)}}
      createOffer(){return {type:"offer",sdp:"test"}}
      setLocalDescription(){}
      setRemoteDescription(){return Promise.resolve()}
    }
  };
  for(const [k,value] of Object.entries(mocks)){
    const old=Object.getOwnPropertyDescriptor(globalThis,k);
    Object.defineProperty(globalThis,k,{configurable:true,value});
    t.after(()=>old?Object.defineProperty(globalThis,k,old):delete globalThis[k]);
  }
  initLink({onTelemetry(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(!dialog.open);
  assert.equal(fields.connect.hidden,true);
  assert.equal(fields.retry.disabled,false);
  blocked=false;
  listeners.click({isTrusted:false});
  assert.ok(listeners.click);
  listeners.click({isTrusted:true});
  assert.ok(!listeners.click);
  assert.ok(!dialog.open);
  await new Promise(resolve=>setImmediate(resolve));
  listeners.message({origin:"http://"+ip+":48261",source:popup,data:{type:"answer"}});
  channel.onopen();
  assert.deepEqual(sent,[token]);
  channel.onmessage({data:JSON.stringify({type:"resume",token:next})});
  assert.deepEqual(JSON.parse(saved),{ip,token:next,viaWindow:true});
  fields.stop.onclick();
  assert.equal(saved,null);
  assert.equal(fields.connect.hidden,false);
});
