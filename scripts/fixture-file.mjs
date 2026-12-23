// Local browser-test fixtures only. Never serve arbitrary paths or repository metadata.
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve, extname} from 'node:path';

const fixtureRoot=resolve('.');
const fixtureExtensions=new Set(['.html','.mjs','.js','.css','.json','.png','.jpg','.jpeg','.webp','.svg','.webmanifest','.ico','.pdf']);
const vendorFixture='/vendor/heic2any-0.0.4.min.js';

export async function readBrowserFixture(pathname){
 const name=pathname==='/'?'/index.html':pathname;
 if((!/^\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)&&name!==vendorFixture)||!fixtureExtensions.has(extname(name)))throw Error('Invalid fixture path');
 const path=resolve(fixtureRoot,'.'+name);
 // Verify and read the SAME descriptor, not a separately checked pathname.
 const handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  if(!(await handle.stat()).isFile())throw Error('Invalid fixture file');
  return {path,bytes:await handle.readFile()};
 }finally{await handle.close();}
}
