import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt("zero", { html: false, breaks: true })
  .enable([
    "heading", "lheading", "paragraph", "blockquote", "list", "escape",
    "backticks", "emphasis", "text", "newline", "entity",
  ]);

export function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined && content !== null) node.append(content);
  return node;
}

export function tagged(value, tag = "span", className) {
  const node = element(tag, className, value.value);
  node.lang = value.lang;
  node.dir = value.direction ?? "auto";
  return node;
}

export function prose(value) {
  const node = tagged(value, "div", "lesson-prose");
  // Only the enabled text-formatting rules produce HTML. Raw tags and links are text.
  node.innerHTML = markdown.render(value.value)
    .replace(/<(\/?)(h)([1-6])>/g, (_, closing, h, level) =>
      `<${closing}${h}${Math.min(6, Number(level) + 3)}>`);
  return node;
}

export function button(label, action, className = "lesson-button") {
  const node = element("button", className, label);
  node.type = "button";
  if (action) node.addEventListener("click", action);
  return node;
}

export function list(items, render = (item) => item, ordered = false) {
  const node = element(ordered ? "ol" : "ul", "lesson-list");
  for (const item of items) node.append(element("li", "", render(item)));
  return node;
}

export function note(text) {
  return element("p", "lesson-note", text);
}

function resourceUrl(resource, base) {
  try {
    if (resource.delivery === "external") {
      const url = new URL(resource.url);
      return url.protocol === "https:" ? url.href : null;
    }
    if (resource.delivery !== "companion") return null;
    const root = new URL(base, document.baseURI);
    const url = new URL(resource.path, root);
    const path = decodeURIComponent(url.pathname);
    if (url.origin === root.origin && path.startsWith(decodeURIComponent(root.pathname)) &&
        !path.split("/").includes("..") && !path.includes("\\") && !url.search && !url.hash) {
      return url.href;
    }
  } catch {
    return null;
  }
  return null;
}

function addResourceDescription(figure, resource) {
  if (!resource.accessibility) return;
  const details = element("details", "lesson-access");
  details.append(element("summary", "", "Description / transcript"), note(resource.accessibility));
  figure.append(details);
}

export function media(context, id, { concealed = false } = {}) {
  if (context.supportAnswerResources?.has(id)) return document.createDocumentFragment();
  concealed ||= context.supportStimuli?.has(id) ?? false;
  const resource = context.resources.get(id);
  if (!resource) return note("This learning resource is unavailable.");
  const figure = element("figure", "lesson-media");
  const caption = concealed ? "Listening or viewing stimulus" : resource.caption;
  figure.append(element("figcaption", "", caption));
  const url = resourceUrl(resource, context.assetBase);

  if (resource.delivery === "inline") {
    figure.append(tagged(resource.inlineText, "p"));
  } else if (resource.delivery === "synthetic" && !concealed) {
    figure.append(tagged(resource.synthesis.text, "p"));
    if (resource.synthesis.deliveryNotes) figure.append(note(resource.synthesis.deliveryNotes));
  } else if (url) {
    if (resource.format.startsWith("audio/") || resource.format.startsWith("video/")) {
      const player = element(resource.format.startsWith("audio/") ? "audio" : "video");
      player.preload = "none";
      player.controls = true;
      if (player instanceof HTMLVideoElement) player.playsInline = true;
      player.setAttribute("aria-label", caption);
      player.addEventListener("error", () => {
        const message = note("Playback failed. This resource may be missing or unavailable.");
        message.setAttribute("role", "status");
        player.replaceWith(message);
      }, { once: true });
      player.src = url;
      figure.append(player);
    } else if (resource.format.startsWith("image/")) {
      const image = element("img");
      image.loading = "lazy";
      image.alt = concealed ? caption : (resource.accessibility || caption);
      image.addEventListener("error", () => {
        image.replaceWith(note("This image could not be loaded."));
      }, { once: true });
      image.src = url;
      figure.append(image);
    } else {
      const link = element("a", "", "Open resource");
      link.href = url;
      link.rel = "noopener noreferrer";
      link.target = "_blank";
      figure.append(link);
    }
  } else if (resource.fallbackBlockId && !concealed && !context.inFallback) {
    figure.append(note("Resource unavailable. Use the supplied alternative below."));
    figure.append(context.renderFallback(resource.fallbackBlockId));
  } else {
    figure.append(note("This resource is unavailable."));
  }

  if (!concealed) addResourceDescription(figure, resource);
  return figure;
}
