/* Minimal DOM stand-ins for the CVP Kits shell tests. No parsing, no layout:
   just enough surface for dashboard.js and shell.js to run inside a vm context. */

export function element(tag = 'div') {
  const node = {
    tagName: tag.toUpperCase(),
    children: [],
    dataset: {},
    attributes: {},
    listeners: {},
    className: '',
    hidden: false,
    disabled: false,
    open: false,
    value: '',
    files: [],
    focused: false,
    classList: { added: [], add(name) { node.classList.added.push(name); } },
    append(...items) { node.children.push(...items); },
    appendChild(child) { node.children.push(child); return child; },
    replaceChildren(...items) { node.children = items; },
    setAttribute(name, value) { node.attributes[name] = value; },
    addEventListener(type, handler) { (node.listeners[type] ||= []).push(handler); },
    dispatch(type, event = {}) {
      for (const handler of node.listeners[type] || []) handler(event);
    },
    click() { node.dispatch('click'); },
    remove() { node.removed = true; },
    showModal() { node.open = true; },
    close() { node.open = false; },
    focus() { node.focused = true; },
    querySelector() { return null; },
  };
  node._text = '';
  node.innerHTML = '';
  // Text is composed from children so assertions can read a rendered line the way
  // a browser would, instead of guessing at string concatenation.
  Object.defineProperty(node, 'textContent', {
    get() { return node.children.length ? node.children.map(child => child.textContent).join('') : node._text; },
    set(value) { node._text = String(value); node.children = []; },
  });
  return node;
}

export function textNode(value) { return { nodeType: 3, textContent: String(value) }; }

/* The dashboard writes one template string and then reads its [data-cvp] handles,
   so the stub rebuilds those handles whenever innerHTML is assigned. */
export function dashboardRoot() {
  const root = element('main');
  const fields = new Map();
  let markup = '';
  Object.defineProperty(root, 'innerHTML', {
    get: () => markup,
    set(value) {
      markup = value;
      fields.clear();
      for (const [, key] of String(value).matchAll(/data-cvp="([^"]+)"/g)) {
        if (fields.has(key)) continue;
        const node = element();
        node.dataset.cvp = key;
        fields.set(key, node);
      }
    },
  });
  root.querySelectorAll = selector => selector === '[data-cvp]' ? [...fields.values()] : [];
  root.field = key => fields.get(key);
  root.fieldKeys = () => [...fields.keys()];
  return root;
}

export function createDocument({ ids = {} } = {}) {
  const anchors = [];
  const document = {
    title: '',
    body: element('body'),
    head: element('head'),
    listeners: {},
    anchors,
    createTextNode(value) { return textNode(value); },
    createElement(tag) {
      const node = element(tag);
      if (tag === 'a') anchors.push(node);
      return node;
    },
    getElementById(id) { return ids[id] ?? null; },
    addEventListener(type, handler) { (document.listeners[type] ||= []).push(handler); },
    dispatch(type, event = {}) {
      for (const handler of document.listeners[type] || []) handler(event);
    },
  };
  return document;
}
