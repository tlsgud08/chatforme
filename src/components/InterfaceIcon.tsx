import {
  HardDriveDownload, Folder, Bookmark, NotebookPen, NotebookText, Puzzle, Cpu, Database, Eye, Download, History, GitMerge, Sparkles, CircleAlert,
  ArrowLeft, ArrowUp, ArrowUpRight, BookOpen, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clapperboard, Copy,
  CircleDollarSign, Crown, TriangleAlert, FileText, GitBranch, Heart, KeyRound, Maximize2, Menu, MessageCircle, MessagesSquare, MoreHorizontal,
  Palette, PanelLeftClose, PanelLeftOpen, Pencil, Plus, RotateCcw, Save, Search, Settings,
  Shield, SlidersHorizontal, Square, Star, Sun, Moon, SunMoon, Trash2, UserRound, Users, X,
} from 'lucide-react';

// Share the same tree-shakable SVG icons across both interface designs.
const icons = {
  imageCache: HardDriveDownload, folder: Folder, bookmark: Bookmark, note: NotebookPen, memory: NotebookText, plugin: Puzzle, model: Cpu, cache: Database, visibility: Eye, download: Download, history: History, merge: GitMerge, generate: Sparkles, alert: CircleAlert,
  back: ArrowLeft, send: ArrowUp, external: ArrowUpRight, works: BookOpen, camera: Camera, copy: Copy,
  check: Check, down: ChevronDown, prev: ChevronLeft, next: ChevronRight, up: ChevronUp, cost: CircleDollarSign, summary: FileText,
  branch: GitBranch, heart: Heart, key: KeyRound, maximize: Maximize2, menu: Menu, chat: MessageCircle, sessions: MessagesSquare,
  more: MoreHorizontal, palette: Palette, collapse: PanelLeftClose, expand: PanelLeftOpen,
  edit: Pencil, plus: Plus, reroll: RotateCcw, save: Save, search: Search, settings: Settings, stage: Clapperboard,
  host: Crown, warning: TriangleAlert, sun: Sun, moon: Moon, admin: Shield, output: SlidersHorizontal, stop: Square, star: Star, theme: SunMoon,
  delete: Trash2, my: UserRound, users: Users, close: X,
};
export type InterfaceIconName = keyof typeof icons;

export default function InterfaceIcon({ name, filled = false }: {
  name: InterfaceIconName; filled?: boolean;
}) {
  const Icon = icons[name];
  return <Icon className="interface-icon" size={17} strokeWidth={1.7} aria-hidden="true" fill={filled ? 'currentColor' : 'none'} />;
}
