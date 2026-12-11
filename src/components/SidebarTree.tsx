import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { TreeNode } from '../types/vault';

interface SidebarTreeProps {
  tree: TreeNode[];
  open: boolean;
  isMobile: boolean;
  activePath: string | null;
  selectedPath: string | null;
  onSelectPath: (path: string) => void;
  onOpenFile: (path: string) => void;
  onClose: () => void;
  onCreateNote: () => void;
}

function filterTree(nodes: TreeNode[], query: string): TreeNode[] {
  if (!query) return nodes;
  const q = query.toLowerCase();
  const result: TreeNode[] = [];

  for (const node of nodes) {
    if (node.isFolder) {
      const filteredChildren = filterTree(node.children, query);
      if (filteredChildren.length > 0 || node.name.toLowerCase().includes(q)) {
        result.push({ ...node, children: filteredChildren });
      }
    } else if (
      node.name.toLowerCase().includes(q) ||
      node.path.toLowerCase().includes(q)
    ) {
      result.push(node);
    }
  }
  return result;
}

function collectAllFolderPaths(nodes: TreeNode[]): string[] {
  const paths: string[] = [];
  for (const n of nodes) {
    if (n.isFolder) {
      paths.push(n.path);
      paths.push(...collectAllFolderPaths(n.children));
    }
  }
  return paths;
}

function renderFileIcon(node: TreeNode) {
  if (node.category === 'image') return <FileImage size={15} className="tree-icon icon-image" />;
  if (node.category === 'pdf') return <FileText size={15} className="tree-icon icon-pdf" />;
  if (node.category === 'code') return <FileCode size={15} className="tree-icon icon-code" />;
  return <FileText size={15} className="tree-icon icon-md" />;
}

export function SidebarTree({
  tree,
  open,
  isMobile,
  activePath,
  selectedPath,
  onSelectPath,
  onOpenFile,
  onClose,
  onCreateNote,
}: SidebarTreeProps) {
  const [filterText, setFilterText] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(collectAllFolderPaths(tree)));
  const lastTapRef = useRef<{ path: string; time: number } | null>(null);

  // Auto-expand folders along activePath and when a new vault is loaded
  useEffect(() => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (prev.size === 0) {
        for (const fp of collectAllFolderPaths(tree)) next.add(fp);
      }
      if (activePath) {
        const segments = activePath.split('/');
        segments.pop();
        let acc = '';
        for (const seg of segments) {
          acc = acc ? `${acc}/${seg}` : seg;
          next.add(acc);
        }
      }
      return next;
    });
  }, [tree, activePath]);

  const filteredTree = useMemo(() => filterTree(tree, filterText.trim()), [tree, filterText]);

  const toggleFolder = (folderPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  /**
   * UX Spec:
   * - 1 Click / Single Tap: focuses/selects file or expands/collapses folder
   * - 2 Clicks / Double Tap (< 350ms): actively opens file in main viewer
   */
  const handleFileSingleClick = (path: string) => {
    onSelectPath(path);
    const now = Date.now();
    if (
      lastTapRef.current &&
      lastTapRef.current.path === path &&
      now - lastTapRef.current.time < 350
    ) {
      lastTapRef.current = null;
      onOpenFile(path);
      if (isMobile) onClose();
    } else {
      lastTapRef.current = { path, time: now };
    }
  };

  const handleFileDoubleClick = (path: string) => {
    lastTapRef.current = null;
    onOpenFile(path);
    if (isMobile) onClose();
  };

  const renderNodes = (nodes: TreeNode[], depth = 0) => {
    return nodes.map((node) => {
      if (node.isFolder) {
        const isExpanded = filterText.trim().length > 0 || expanded.has(node.path);
        return (
          <div key={node.path} className="tree-folder-group">
            <button
              type="button"
              className={`tree-row tree-folder ${selectedPath === node.path ? 'is-selected' : ''}`}
              style={{ paddingLeft: `${10 + depth * 14}px` }}
              onClick={() => {
                onSelectPath(node.path);
                toggleFolder(node.path);
              }}
              aria-expanded={isExpanded}
            >
              <span className="tree-chevron">
                {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </span>
              {isExpanded ? (
                <FolderOpen size={15} className="tree-icon icon-folder" />
              ) : (
                <Folder size={15} className="tree-icon icon-folder" />
              )}
              <span className="tree-label">{node.name}</span>
            </button>
            {isExpanded && node.children.length > 0 && (
              <div className="tree-children">{renderNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      const isActive = activePath === node.path;
      const isSelected = selectedPath === node.path;

      return (
        <div
          key={node.path}
          role="treeitem"
          tabIndex={0}
          aria-selected={isSelected || isActive}
          className={`tree-row tree-file ${isActive ? 'is-active' : ''} ${
            isSelected ? 'is-selected' : ''
          }`}
          style={{ paddingLeft: `${26 + depth * 14}px` }}
          onClick={() => handleFileSingleClick(node.path)}
          onDoubleClick={() => handleFileDoubleClick(node.path)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleFileDoubleClick(node.path);
            }
          }}
          title={`${node.path} — 1 clic selecciona, doble clic abre`}
        >
          {renderFileIcon(node)}
          <span className="tree-label">{node.name}</span>
          {isSelected && !isActive && <span className="tree-badge">SELEC</span>}
          {isActive && <span className="tree-badge active">OPEN</span>}
        </div>
      );
    });
  };

  return (
    <>
      {isMobile && open && (
        <div className="sidebar-backdrop" onClick={onClose} aria-hidden="true" />
      )}
      <aside
        className={`app-sidebar ${open ? 'is-open' : 'is-collapsed'} ${
          isMobile ? 'is-drawer' : ''
        }`}
        id="sidebar"
        data-collapsed={!open}
        aria-label="Panel navegable de documentos"
      >
        <div className="sidebar-top-bar">
          <span className="sidebar-heading">PANEL NAVEGABLE</span>
          <div className="sidebar-top-actions">
            <button
              type="button"
              className="btn-icon"
              onClick={onCreateNote}
              title="Crear nueva nota Markdown"
              aria-label="Crear nueva nota"
            >
              <Plus size={15} />
            </button>
            {isMobile && (
              <button
                type="button"
                className="btn-icon sidebar-close-btn"
                onClick={onClose}
                aria-label="Cerrar panel"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        <div className="sidebar-header">
          <div className="tree-filter-wrap">
            <Search size={14} className="tree-filter-icon" />
            <input
              type="text"
              id="tree-filter-input"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filtrar árbol..."
              aria-label="Filtrar árbol de archivos"
            />
            {filterText && (
              <button
                type="button"
                className="tree-filter-clear"
                onClick={() => setFilterText('')}
                aria-label="Limpiar filtro"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        <nav className="file-tree-nav" id="file-tree" role="tree">
          {filteredTree.length > 0 ? (
            renderNodes(filteredTree)
          ) : (
            <div className="tree-empty">Sin archivos que coincidan</div>
          )}
        </nav>

        <div className="sidebar-hint">
          <span>1 clic: seleccionar / carpeta</span>
          <span>2 clics / Enter: abrir archivo</span>
        </div>
      </aside>
    </>
  );
}
