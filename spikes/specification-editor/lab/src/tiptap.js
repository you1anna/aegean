import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
const editor = new Editor({ element: document.getElementById('root'), extensions: [StarterKit, Markdown], content: '', injectCSS: false });
window.lab = { set: async t => { editor.commands.setContent(t, { contentType: 'markdown' }); }, get: () => editor.getMarkdown() };
