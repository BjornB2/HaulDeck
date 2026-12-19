import {packager} from "@electron/packager";
import {cpSync,writeFileSync,mkdtempSync,existsSync,mkdirSync} from "node:fs";
import {promisify} from "node:util";
import {execFile,execFileSync} from "node:child_process";
import {resolve,join} from "node:path";
import {tmpdir} from "node:os";
import sharp from "sharp";
import icons from "png2icons";

const root = mkdtempSync(join(tmpdir(),"hauldeck-pack-"));
const output=resolve(process.env.OUTPUT || "dist");
mkdirSync(output,{recursive:true});
console.log("Staging",root);
const dir=join(root,"stage");
cpSync("src",dir,{recursive:true});
for(const item of ["index.html","assets","public","service-worker.js"])
  cpSync("../"+item, join(dir,"site",item),{recursive:true});
const icon=join(root,"icon");
const png=await sharp("../public/icons/icon.svg",{density:144}).resize(1024,1024).png().toBuffer();
writeFileSync(join(dir,"icon.png"),png);
writeFileSync(icon+".ico",icons.createICO(png,icons.BICUBIC,0,true));
writeFileSync(icon+".icns",icons.createICNS(png,icons.BICUBIC,0));
const targets={"macOS-arm64":"darwin","macOS-x64":"darwin","Windows-x64":"win32","Linux-x64":"linux"};
await Promise.all(Object.entries(targets).map(async ([target,platform])=>{
  if(process.argv[2] && process.argv[2]!==target) return;
  const [folder]=await packager({dir,platform,name:"HaulDeck",arch:target.split("-")[1],electronVersion:"45.8.2",
    out:root,prune:false,appBundleId:"io.github.bjornb2.hauldeck",icon,osxSign:false});
  const base="HaulDeck-"+target;
  const file=join(output,base+(platform==="linux"?".tar.gz":".zip"));
  if(existsSync(file)) throw Error("Choose an empty OUTPUT before packaging "+file);
  if(platform==="darwin") {
    const bundle=join(folder,"HaulDeck.app");
    execFileSync("codesign",["--force","--deep","--sign","-",bundle]);
    execFileSync("codesign",["--verify","--deep","--strict",bundle]);
    await promisify(execFile)("ditto",["-c","-k","--keepParent",folder,file]);
  } else {
    const args=platform==="linux"?["tar",["-czf",file,base]]:["zip",["-qr",file,base]];
    const archive=join(root,"archive-"+target);
    mkdirSync(archive);
    cpSync(folder,join(archive,base),{recursive:true});
    await promisify(execFile)(...args,{cwd:archive,env:{...process.env,COPYFILE_DISABLE:"1"}});
  }
  console.log(file);
}));
