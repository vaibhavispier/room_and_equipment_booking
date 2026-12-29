import { useEffect } from 'react';

function setMetaTag(name, content) {
  if (!content) return;
  let tag = document.querySelector(`meta[name="${name}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute('name', name);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

/**
 * Updates per-route document title, meta description, and robots directives.
 */
export function useDocumentMeta({ title, description, robots = 'index, follow' }) {
  useEffect(() => {
    if (title) {
      document.title = title;
    }
    if (description) {
      setMetaTag('description', description);
    }
    if (robots) {
      setMetaTag('robots', robots);
    }
  }, [title, description, robots]);
}
