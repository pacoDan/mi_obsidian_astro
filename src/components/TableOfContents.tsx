import { useEffect, useState } from 'react';
import { List } from 'lucide-react';
import type { HeadingItem } from '../types/vault';

interface TableOfContentsProps {
  headings: HeadingItem[];
  scrollContainerSelector?: string;
}

export function TableOfContents({
  headings,
  scrollContainerSelector = '#main-content',
}: TableOfContentsProps) {
  const [activeId, setActiveId] = useState<string>('');

  useEffect(() => {
    if (headings.length === 0) {
      setActiveId('');
      return;
    }

    setActiveId(headings[0].id);
    const container = document.querySelector(scrollContainerSelector);
    if (!container) return;

    const handleScroll = () => {
      const containerTop = container.getBoundingClientRect().top;
      let current = headings[0].id;
      for (const h of headings) {
        const el = document.getElementById(h.id);
        if (!el) continue;
        const offset = el.getBoundingClientRect().top - containerTop;
        if (offset <= 90) {
          current = h.id;
        } else {
          break;
        }
      }
      setActiveId(current);
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, [headings, scrollContainerSelector]);

  const handleJump = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveId(id);
    }
  };

  return (
    <aside className="app-toc" id="toc-container" aria-label="Tabla de contenidos">
      <div className="toc-header">
        <List size={14} />
        <span>EN ESTE DOCUMENTO</span>
      </div>
      <nav className="toc-nav" id="toc-list">
        {headings.length === 0 ? (
          <p className="toc-empty">Sin encabezados</p>
        ) : (
          <ul className="toc-ul">
            {headings.map((item) => (
              <li
                key={item.id}
                className={`toc-item level-${Math.min(item.level, 4)} ${
                  activeId === item.id ? 'is-active' : ''
                }`}
              >
                <a
                  href={`#${item.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    handleJump(item.id);
                  }}
                >
                  {item.text}
                </a>
              </li>
            ))}
          </ul>
        )}
      </nav>
    </aside>
  );
}
