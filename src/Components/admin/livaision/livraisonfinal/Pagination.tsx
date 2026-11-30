import React from 'react';
import { ConfigProvider, Select } from 'antd';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { THEME_PAGE } from '../../../../Modules/Referentiels/theme';
import { useTranslation } from 'react-i18next';

interface PaginationProps {
  totalItems: number;
  itemsPerPage: number;
  currentPage: number;
  onPageChange: (page: number) => void;
  /** Si fourni, affiche le choix du nombre de lignes par page (10 / 20 / 50 / 100). */
  onItemsPerPageChange?: (taille: number) => void;
  pageSizeOptions?: number[];
}

/** Pages affichées : la première, la page en cours et la dernière (1 … 3 … 5). */
const pagesAffichees = (courante: number, total: number): (number | '…')[] => {
  const pages = [...new Set([1, courante, total])].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const resultat: (number | '…')[] = [];
  pages.forEach((p, i) => {
    if (i > 0 && p - pages[i - 1] > 1) resultat.push('…');
    resultat.push(p);
  });
  return resultat;
};

const carre = 'flex h-8 min-w-8 items-center justify-center rounded-[10px] px-1.5 text-sm transition-colors';

/** Pagination compacte, même aspect que la page Catégories : total, ‹ 1 … n ›, « 10 / page ». */
const Pagination: React.FC<PaginationProps> = ({
  totalItems,
  itemsPerPage,
  currentPage,
  onPageChange,
  onItemsPerPageChange,
  pageSizeOptions = [10, 20, 50, 100],
}) => {
  const { t } = useTranslation();
  const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));
  const start = totalItems === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const end = Math.min(currentPage * itemsPerPage, totalItems);
  const fleche = (desactive: boolean) =>
    `${carre} ${desactive ? 'cursor-not-allowed text-slate-300' : 'text-slate-700 hover:bg-slate-100'}`;

  return (
    <ConfigProvider theme={THEME_PAGE}>
      {/* Téléphone : total et « 10 / page » sur une ligne, numéros centrés dessous. Ordinateur : une seule ligne à droite. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-4 sm:justify-end">
        <span className="order-1 text-sm text-slate-600">{t('pagination.range', { start, end, total: totalItems })}</span>
        <nav className="order-3 flex w-full items-center justify-center gap-1 sm:order-2 sm:w-auto" aria-label="Pagination">
          <button type="button" className={fleche(currentPage <= 1)} disabled={currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)} aria-label="‹">
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
          </button>
          {pagesAffichees(currentPage, totalPages).map((p, i) =>
            p === '…' ? (
              <span key={`trou-${i}`} className="w-6 select-none text-center text-base font-bold tracking-widest text-slate-700" aria-hidden>…</span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => onPageChange(p)}
                aria-current={p === currentPage ? 'page' : undefined}
                className={`${carre} ${p === currentPage
                  ? 'border border-purple-950 bg-purple-50 font-semibold text-purple-950'
                  : 'text-slate-700 hover:bg-slate-100'}`}
              >
                {p}
              </button>
            ),
          )}
          <button type="button" className={fleche(currentPage >= totalPages)} disabled={currentPage >= totalPages}
            onClick={() => onPageChange(currentPage + 1)} aria-label="›">
            <ChevronRight className="h-4 w-4 rtl:rotate-180" />
          </button>
        </nav>
        {onItemsPerPageChange && (
          <Select
            className="pagination-taille order-2 sm:order-3"
            value={itemsPerPage}
            onChange={onItemsPerPageChange}
            options={pageSizeOptions.map((n) => ({ value: n, label: `${n} ${t('pagination.perPage')}` }))}
            popupMatchSelectWidth={false}
            style={{ minWidth: 118 }}
          />
        )}
      </div>
    </ConfigProvider>
  );
};

export default Pagination;
