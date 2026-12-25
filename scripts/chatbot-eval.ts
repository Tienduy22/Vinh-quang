import fs from 'node:fs';import {ruleClassify} from '../src/lib/chatbot/classifier';
const rows=JSON.parse(fs.readFileSync('tests/chatbot/fixtures/v21-intent-golden.json','utf8')) as {id:string;question:string;intent:string;family:string}[];
const counts:Record<string,{total:number;correct:number}>={},errors=[];
for(const x of rows){const actual=ruleClassify(x.question).intent;const b=counts[x.intent]||={total:0,correct:0};b.total++;if(actual===x.intent)b.correct++;else errors.push({...x,actual});}
console.log(JSON.stringify({total:rows.length,baseFamilies:new Set(rows.map(r=>r.family)).size,correct:rows.length-errors.length,accuracy:(rows.length-errors.length)/rows.length,byIntent:counts,errors},null,2));
if(errors.length/rows.length>0.05)process.exitCode=1;
