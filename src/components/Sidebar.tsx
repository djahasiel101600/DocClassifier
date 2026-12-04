import {
  Archive,
  BarChart3,
  BookOpen,
  CheckSquare,
  Clock,
  FolderTree,
  History,
  MapPin,
  QrCode,
  ScanLine,
  Tags,
  X,
} from 'lucide-react';

export type NavSection =
  | 'binders'
  | 'batch-scanner'
  | 'ocr-training'
  | 'qr-scanner'
  | 'locations'
  | 'categories'
  | 'circulation'
  | 'overdue'
  | 'audits'
  | 'labels'
  | 'reports';

interface SidebarProps {
  activeView: NavSection;
  onSelectView: (view: NavSection) => void;
  totalBinders: number;
  overdueCount: number;
  borrowedCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeView,
  onSelectView,
  totalBinders,
  overdueCount,
  borrowedCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navGroups: Array<{
    heading: string;
    items: Array<{
      id: NavSection;
      label: string;
      icon: typeof Archive;
      count?: number;
      alert?: boolean;
    }>;
  }> = [
    {
      heading: 'Document Registry',
      items: [
        { id: 'binders', label: 'All Binders', icon: Archive, count: totalBinders },
        { id: 'batch-scanner', label: 'Batch Cover OCR', icon: ScanLine },
        { id: 'ocr-training', label: 'OCR Training', icon: BookOpen },
        { id: 'qr-scanner', label: 'QR Desk Scanner', icon: QrCode },
      ],
    },
    {
      heading: 'Storage & Circulation',
      items: [
        { id: 'locations', label: 'Cabinets & Shelves', icon: MapPin },
        { id: 'categories', label: 'Categories & Rules', icon: FolderTree },
        { id: 'circulation', label: 'Circulation Log', icon: History, count: borrowedCount },
        { id: 'overdue', label: 'Overdue Returns', icon: Clock, count: overdueCount, alert: overdueCount > 0 },
        { id: 'audits', label: 'Shelf Audits', icon: CheckSquare },
      ],
    },
    {
      heading: 'Labels & Insights',
      items: [
        { id: 'labels', label: 'QR Label Sheets', icon: Tags },
        { id: 'reports', label: 'Inventory Reports', icon: BarChart3 },
      ],
    },
  ];

  const handleNav = (id: NavSection) => {
    onSelectView(id);
    onCloseMobile();
  };

  const content = (
    <aside className="w-[256px] h-full bg-[#F4F5F7] border-r border-slate-200 flex flex-col select-none shrink-0">
      <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
        <button
          type="button"
          onClick={() => handleNav('binders')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 rounded"
        >
          <div className="w-7 h-7 rounded-md bg-orange-600 flex items-center justify-center text-white shrink-0">
            <Archive className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 whitespace-nowrap">
            DocClassifier
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 py-3 border-b border-slate-200/80">
        <div className="text-xs font-medium text-slate-700 truncate">Main Records Office</div>
        <div className="text-[11px] text-slate-500 truncate">Physical Binder Registry</div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Primary navigation">
        {navGroups.map((group) => (
          <div key={group.heading}>
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold tracking-wide text-slate-500">
              {group.heading}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-[13px] font-medium transition-colors duration-150 whitespace-nowrap ${
                      active
                        ? 'bg-white text-slate-900 border border-slate-200 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-orange-600' : 'text-slate-500'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span
                        className={`font-mono tabular-nums text-[11px] shrink-0 ${
                          item.alert ? 'text-red-700 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="px-4 py-3 border-t border-slate-200 text-[11px] text-slate-500">
        Local Server Database · Active
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-full shrink-0 no-print">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/30"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
