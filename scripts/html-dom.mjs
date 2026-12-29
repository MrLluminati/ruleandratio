import {JSDOM} from 'jsdom';

// Small, deliberately limited adapter for the repository's local build/validation scripts.
// JSDOM's default inert mode is intentional: do not enable scripts or external resources.
export function load(markup, options = {}, isDocument = true) {
  if (Object.keys(options).length !== 0) throw new TypeError('HTML adapter accepts no parser options');
  const dom = isDocument ? new JSDOM(markup) : null;
  const root = dom ? dom.window.document : JSDOM.fragment(markup);
  const wrap = nodes => new Selection([...new Set(nodes.filter(Boolean))]);

  class Selection {
    constructor(nodes) { this.nodes = nodes; }
    get length() { return this.nodes.length; }
    toArray() { return [...this.nodes]; }
    first() { return this.eq(0); }
    eq(index) { return wrap([this.nodes.at(index)]); }
    find(selector) { return wrap(this.nodes.flatMap(node => [...node.querySelectorAll(selector)])); }
    children(selector) {
      const nodes = this.nodes.flatMap(node => [...node.children]);
      return wrap(selector === undefined ? nodes : nodes.filter(node => node.matches(selector)));
    }
    closest(selector) { return wrap(this.nodes.map(node => node.closest(selector))); }
    prev() { return wrap(this.nodes.map(node => node.previousElementSibling)); }
    next() { return wrap(this.nodes.map(node => node.nextElementSibling)); }
    filter(predicate) { return wrap(this.nodes.filter((node, index) => predicate(index, node))); }
    attr(name) {
      const node = this.nodes[0];
      if (!node) return undefined;
      return name === undefined
        ? Object.fromEntries([...node.attributes].map(attribute => [attribute.name, attribute.value]))
        : node.getAttribute(name) ?? undefined;
    }
    text() { return this.nodes.map(node => node.textContent ?? '').join(''); }
    html(value) {
      if (value === undefined) return this.nodes[0]?.innerHTML ?? null;
      for (const node of this.nodes) node.innerHTML = value;
      return this;
    }
    remove() { for (const node of this.nodes) node.remove(); return this; }
    removeAttr(name) { for (const node of this.nodes) node.removeAttribute(name); return this; }
    append(value) {
      for (const node of this.nodes) node.insertAdjacentHTML('beforeend', value);
      return this;
    }
  }

  const select = input => {
    if (typeof input === 'string') return wrap([...root.querySelectorAll(input)]);
    if (input?.nodeType === 1) return wrap([input]);
    throw new TypeError('Expected a CSS selector or DOM element');
  };
  select.html = () => {
    if (dom) return dom.serialize();
    const template = root.ownerDocument.createElement('template');
    template.content.append(root.cloneNode(true));
    return template.innerHTML;
  };
  return select;
}
