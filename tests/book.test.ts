import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { applyPatch } from 'diff';
import { createBookPatch, serializeSnapshot } from '../app/book/patch';
import template from '../content/book.json';
import { bookLeaves, extraFields, normalizeBook, spreadPages } from '../app/book/structure';
import { parseBook } from '../app/book/content';
import { sourceEdges, connectedSources, validateSources, type SourceItem } from '../app/sources/model';

const firstNote: SourceItem = {
 id: 'first',
 type: 'note',
 title: '첫 번째 메모',
 body: '원고의 시작을 기록한다.',
 attribution: '',
 locator: '',
 url: '',
 tags: [],
 related: ['second', 'second'],
 x: 200,
 y: 200,
};
const sourceFixture: SourceItem[] = [
 firstNote,
 { ...firstNote, id: 'second', title: '두 번째 메모', related: ['first'] },
 { ...firstNote, id: 'third', title: '세 번째 메모', related: ['second'] },
];

test('no changes produces no patch, including validated template sources',()=>{
 assert.equal(createBookPatch(template),'');
 assert.equal(createBookPatch({...template,sources:validateSources(template.sources)}),'');
});
test('patch preserves manuscript, jacket, style and sources, including non-ASCII text',()=>{
 const changed = { ...structuredClone(template), sources: validateSources(sourceFixture) };
 changed.book.title='나의 책 📖';changed.book.source+='\n\n새 문장과 중괄호 { text }\n';changed.book.backCover='data:image/png;base64,AAAA';changed.settings.fontSize=22;
 const patch=createBookPatch(changed);
 assert.match(patch,/--- a\/content\/book.json/);assert.match(patch,/\+\+\+ b\/content\/book.json/);
 assert.equal(applyPatch(serializeSnapshot(template),patch),serializeSnapshot(changed));
});
test('downloaded patch passes git apply --check against the real repository snapshot',()=>{
 const dir=mkdtempSync(join(tmpdir(),'one-page-patch-'));
 try {
  mkdirSync(join(dir,'content'));
  const source=readFileSync(new URL('../content/book.json',import.meta.url),'utf8');
  assert.equal(source,serializeSnapshot(template),'Format content/book.json with two spaces and a final newline before building.');
  writeFileSync(join(dir,'content/book.json'),source);
  const changed=structuredClone(template);changed.book.author='새로운 저자';changed.book.publicationInfo='초판 2026\nISBN 준비 중';
  writeFileSync(join(dir,'changes.patch'),createBookPatch(changed));
  execFileSync('git',['init','-q'],{cwd:dir});
  execFileSync('git',['apply','--check','changes.patch'],{cwd:dir});
  execFileSync('git',['apply','changes.patch'],{cwd:dir});
  assert.deepEqual(JSON.parse(readFileSync(join(dir,'content/book.json'),'utf8')),changed);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('old book files keep their manuscript without injecting new sample jacket text',()=>{
 const legacy=Object.fromEntries(Object.entries(template.book).filter(([key])=>!extraFields.includes(key as typeof extraFields[number])));
 const book=normalizeBook(legacy);assert.equal(book.source,template.book.source);assert.equal(book.frontFlap,'');assert.equal(book.backCover,'');
 assert.deepEqual(normalizeBook(JSON.parse(JSON.stringify(template.book))),template.book);
});
test('single and spread traversal cover every leaf exactly once, in both directions',()=>{
 for(let n=1;n<15;n++)for(const book of [template.book,{...template.book,frontFlap:'',publicationInfo:'',backFlap:'',backCoverText:''}]){
  const leaves=bookLeaves(book,Array.from({length:n},(_,i)=>({label:`page ${i}`,excerpt:''})));
  const forward:number[]=[],reverse:number[]=[];
  for(let p=0;p<leaves.length;){const visible=spreadPages(p,leaves,true);forward.push(...visible);for(const i of visible)assert.deepEqual(spreadPages(i,leaves,true),visible);p=visible.at(-1)!+1;}
  for(let p=leaves.length-1;p>=0;){const visible=spreadPages(p,leaves,true);reverse.push(...visible.slice().reverse());p=visible[0]-1;}
  assert.deepEqual(forward,leaves.map((_,i)=>i));assert.deepEqual(reverse,forward.slice().reverse());
  for(let i=0;i<leaves.length;i++)assert.deepEqual(spreadPages(i,leaves,false),[i]);
 }
});
test('Markdown and supported MDX are content; expressions and imports are rejected',()=>{
 assert.equal(parseBook(template.book.source,template.book.format).error,'');
 assert.equal(parseBook('# Hello\n\n{ ordinary text }','md').error,'');
 for(const source of ['{alert(1)}','import X from "x"','<Unknown />','<Callout title={danger()} />'])assert.notEqual(parseBook(source).error,'');
});
test('source connections are undirected, deduplicated, and validated on import', () => {
 const edges = sourceEdges(sourceFixture);
 assert.deepEqual(edges.map(edge => edge.id), ['first::second', 'second::third']);
 assert.deepEqual(connectedSources(sourceFixture, 'first').map(item => item.id), ['second']);
 assert.deepEqual(connectedSources(sourceFixture, 'second').map(item => item.id), ['first', 'third']);
 assert.deepEqual(connectedSources(sourceFixture, 'third').map(item => item.id), ['second']);

 const imported = validateSources(sourceFixture);
 assert.deepEqual(imported[0].related, ['second']);
 assert.throws(() => validateSources([...sourceFixture, firstNote]));
 assert.equal(validateSources([{ ...firstNote, url: 'javascript:alert(1)' }])[0].url, '');
});
