import { Editor, rootCtx, defaultValueCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { getMarkdown, replaceAll } from '@milkdown/kit/utils';
const editor = await Editor.make().config(ctx => { ctx.set(rootCtx, document.getElementById('root')); ctx.set(defaultValueCtx, ''); }).use(commonmark).use(gfm).create();
window.lab = { set: async t => editor.action(replaceAll(t)), get: () => editor.action(getMarkdown()) };
