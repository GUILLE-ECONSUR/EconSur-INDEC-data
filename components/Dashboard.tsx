'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { BarChart3, Database, ExternalLink, FlaskConical, GitCompareArrows, Info, PanelLeftClose, PanelLeftOpen, RefreshCw, Link2, TableProperties, ChevronDown, ChevronUp } from 'lucide-react';
import { categories, conventionalSigns, datasets } from '@/lib/catalog';
import MetricCard, { cards } from './MetricCard';
import Explorer from './Explorer';
import TradeBreakdown, { TRADE_VIEWS } from './TradeBreakdown';
import RealWages, { REAL_WAGES_VIEW } from './RealWages';
import IpcCategories, { IPC_CATEGORIES_VIEW } from './IpcCategories';
import WholesalePrices, { WHOLESALE_VIEW } from './WholesalePrices';
import EmaeGroups, { EMAE_GROUPS_VIEW } from './EmaeGroups';
import { LaborRates, LaborAreas, LABOR_RATES_VIEW, LABOR_AREAS_VIEW } from './LaborMarket';
import IccComponents, { ICC_VIEW } from './IccComponents';
import EmaeContributions, { EMAE_CONTRIB_VIEW } from './EmaeContributions';
import Compare from './Compare';
import Lab from './Lab';
import Summary from './Summary';
import TradeBalance, { BALANCE_VIEW } from './TradeBalance';
import TradePrices, { TRADE_PRICES_VIEW } from './TradePrices';
import ReportTray from './ReportTray';
import { clearFilters, useUrlState } from '@/lib/url-state';
import { getFetchedAt, refreshData, subscribeFetchedAt } from '@/lib/series';
import ThemeSwitch from './ThemeSwitch';

type View = 'summary' | 'series' | 'compare' | 'dictionary' | 'lab';
const NAV = ['vista', 'categoria', 'conjunto'];

const HEADINGS: Record<View, [string, string]> = {
  summary: ['Tablero de coyuntura', 'Todos los indicadores principales en una sola tabla.'],
  lab: ['Laboratorio de análisis', 'Deflactá, calculá variaciones, construí índices y compará series en dos ejes.'],
  series: ['Explorador de datos', 'Elegí una serie, analizala y descargá las observaciones originales del INDEC.'],
  compare: ['Comparador de series', 'Comparación temporal con base 100 en un período común.'],
  dictionary: ['Catálogo de indicadores', 'Los servicios de la API-INDEC integrados, con sus columnas.']
};

/** El tablero se arma en el navegador: así los filtros pueden leerse de la dirección al abrir un enlace. */
export default function Dashboard() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    // Pegar otro enlace en la misma pestaña solo cambia el "#": se recarga para aplicarlo.
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    return () => window.removeEventListener('hashchange', reload);
  }, []);
  return mounted ? <Board /> : <div className="chart-empty">Cargando…</div>;
}

function Board() {
  const [view, setView] = useUrlState<View>('vista', 'series');
  const [category, setCategory] = useUrlState('categoria', 'Todas');
  const [selected, setSelected] = useUrlState('conjunto', 'ipc');
  const [copied, setCopied] = useState(false);
  const fetchedAt = useSyncExternalStore(subscribeFetchedAt, getFetchedAt, () => '');
  const [version, setVersion] = useState(0);

  const [hidden, setHidden] = useState(false);
  const [cardsClosed, setCardsClosed] = useState(false);

  useEffect(() => {
    try {
      setHidden(localStorage.getItem('series-ar:menu') === 'oculto');
      setCardsClosed(localStorage.getItem('series-ar:tarjetas') === 'contraidas');
    } catch {}
    // Con la pestaña abierta, vuelve a consultar INDEC cada hora.
    const timer = setInterval(() => { refreshData(false); setVersion(v => v + 1); }, 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  const toggleMenu = () => setHidden(h => {
    try { localStorage.setItem('series-ar:menu', h ? 'visible' : 'oculto'); } catch {}
    return !h;
  });

  const toggleCards = () => setCardsClosed(c => {
    try { localStorage.setItem('series-ar:tarjetas', c ? 'visibles' : 'contraidas'); } catch {}
    return !c;
  });

  const open = (next: View) => { if (next !== view) { clearFilters(NAV); setView(next); } };
  const choose = (id: string) => { if (id !== selected) { clearFilters(NAV); setSelected(id); } };
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(location.href); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt('Copiá el enlace:', location.href); }
  };

  const ds = datasets.find(d => d.id === selected) ?? datasets[0];
  const trade = TRADE_VIEWS.find(v => v.id === selected);
  // Las vistas derivadas se listan a continuación del conjunto del que salen.
  const views = [BALANCE_VIEW, TRADE_PRICES_VIEW, ...TRADE_VIEWS, REAL_WAGES_VIEW, IPC_CATEGORIES_VIEW, WHOLESALE_VIEW, EMAE_GROUPS_VIEW, EMAE_CONTRIB_VIEW, LABOR_RATES_VIEW, LABOR_AREAS_VIEW, ICC_VIEW];
  const derived = views.find(v => v.id === selected);
  const list: { id: string; title: string; category: string }[] = datasets.flatMap(d => [d, ...views.filter(v => v.base === d.id)]);
  const visible = category === 'Todas' ? list : list.filter(d => d.category === category);
  const nav = (id: View, icon: React.ReactNode, text: string) => (
    <button className={view === id ? 'nav-item active' : 'nav-item'} onClick={() => open(id)} aria-label={text}>{icon} {text}</button>
  );

  return (
    <main className={hidden ? 'shell menu-hidden' : 'shell'}>
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">S<span>AR</span></div><div><strong>Series AR</strong><small>Observatorio económico</small></div></div>
        <div className="side-label">PLATAFORMA</div>
        {nav('summary', <TableProperties size={17} />, 'Tablero de coyuntura')}
        {nav('series', <BarChart3 size={17} />, 'Panel de indicadores')}
        {nav('dictionary', <Database size={17} />, 'Catálogo estadístico')}
        {nav('compare', <GitCompareArrows size={17} />, 'Comparador')}
        {nav('lab', <FlaskConical size={17} />, 'Laboratorio')}
        <button className="nav-item" onClick={toggleMenu} aria-label="Ocultar menú"><PanelLeftClose size={17} /> Ocultar menú</button>
        <div className="side-foot"><span className="live-dot" /> Fuente oficial <small>INDEC · API REST</small></div>
      </aside>

      <section className="main">
        <header className="topbar">
          {hidden && <button className="refresh menu-open" onClick={toggleMenu}><PanelLeftOpen size={14} /> Menú</button>}
          <div className="topbar-title"><div className="eyebrow">ECONSUR · ARGENTINA · DATOS ABIERTOS</div><h1>Observatorio económico</h1><p>Indicadores oficiales para analizar la economía y la sociedad argentinas.</p></div>
          <button className="refresh" onClick={copyLink}><Link2 size={14} /> {copied ? 'Copiado' : 'Copiar enlace'}</button>
          <ReportTray />
          <ThemeSwitch />
          <a className="source-link" href="https://api.indec.gob.ar/datasets" target="_blank" rel="noreferrer">Catálogo API-INDEC <ExternalLink size={14} /></a>
        </header>

        {view === 'series' && (
          <>
            <div className="section-head">
              <div><h2>Últimos datos publicados</h2><p>Último período disponible · variaciones calculadas sobre las series de INDEC.{fetchedAt && ` Consultado a INDEC el ${new Date(fetchedAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }).replace(/\.$/, '')}.`}</p></div>
              <div className="export-actions">
                <button className="refresh" onClick={toggleCards} aria-expanded={!cardsClosed} title={cardsClosed ? 'Mostrar tarjetas' : 'Contraer tarjetas'}>{cardsClosed ? <ChevronDown size={14} /> : <ChevronUp size={14} />} {cardsClosed ? 'Mostrar tarjetas' : 'Contraer tarjetas'}</button>
                <button className="refresh" onClick={() => { refreshData(); setVersion(v => v + 1); }}><RefreshCw size={14} /> Actualizar</button>
              </div>
            </div>
            {!cardsClosed && <div className="metrics-grid">{cards.map(card => <MetricCard key={card.dataset} card={card} version={version} />)}</div>}
          </>
        )}

        <section className="explorer">
          <div className="section-head explorer-heading">
            <div><h2>{HEADINGS[view][0]}</h2><p>{HEADINGS[view][1]}</p></div>
            <span className="count-pill">{datasets.length} servicios de INDEC</span>
          </div>

          {view === 'dictionary' && (
            <div className="dictionary-grid">
              {categories.filter(c => c !== 'Todas').map(c => (
                <section className="dictionary-category" key={c}>
                  <h3>{c}</h3>
                  {datasets.filter(d => d.category === c).map(d => (
                    <button className="dictionary-item" key={d.id} onClick={() => { clearFilters(NAV); setSelected(d.id); setCategory(c); setView('series'); }}>
                      <strong>{d.title}</strong><span>/{d.endpoint}</span><small title={d.fields.join(', ')}>{d.fields.length} campos · clave primaria de {d.primaryKey.length}</small>
                    </button>
                  ))}
                </section>
              ))}
            </div>
          )}

          {view === 'summary' && <Summary version={version} />}
          {view === 'compare' && <Compare version={version} />}
          {view === 'lab' && <Lab version={version} />}

          {view === 'series' && (
            <>
              <div className="tabs">
                {categories.map(c => (
                  <button key={c} className={category === c ? 'tab active' : 'tab'} onClick={() => {
                    setCategory(c);
                    if (c !== 'Todas' && (derived?.category ?? ds.category) !== c) choose(datasets.find(d => d.category === c)!.id);
                  }}>{c}</button>
                ))}
              </div>
              <div className="workspace">
                <div className="dataset-list">
                  <div className="list-title">CONJUNTOS DE DATOS</div>
                  {visible.map(d => (
                    <button key={d.id} className={selected === d.id ? 'dataset-item selected' : 'dataset-item'} onClick={() => choose(d.id)}>
                      <span className="dataset-name">{d.title}</span><span className="dataset-cat">{d.category}</span>
                    </button>
                  ))}
                </div>
                {/* `key` reinicia filtros al cambiar de conjunto. */}
                {selected === BALANCE_VIEW.id ? <TradeBalance version={version} />
                  : selected === TRADE_PRICES_VIEW.id ? <TradePrices version={version} />
                  : trade ? <TradeBreakdown key={trade.id} view={trade} version={version} />
                  : selected === REAL_WAGES_VIEW.id ? <RealWages version={version} />
                  : selected === IPC_CATEGORIES_VIEW.id ? <IpcCategories version={version} />
                  : selected === WHOLESALE_VIEW.id ? <WholesalePrices version={version} />
                  : selected === EMAE_GROUPS_VIEW.id ? <EmaeGroups version={version} />
                  : selected === EMAE_CONTRIB_VIEW.id ? <EmaeContributions version={version} />
                  : selected === LABOR_RATES_VIEW.id ? <LaborRates version={version} />
                  : selected === LABOR_AREAS_VIEW.id ? <LaborAreas version={version} />
                  : selected === ICC_VIEW.id ? <IccComponents version={version} />
                  : <Explorer key={ds.id} ds={ds} version={version} />}
              </div>
            </>
          )}
        </section>

        <section className="methodology">
          <h3><Info size={15} /> Criterios de lectura</h3>
          <p>Los valores se presentan en la unidad publicada por el INDEC. Las variaciones calculadas por el tablero son operaciones propias y pueden diferir de los informes técnicos por redondeos o metodología.</p>
          <div className="sign-grid">{Object.entries(conventionalSigns).map(([sign, text]) => <span key={sign}><b>{sign}</b> {text}</span>)}</div>
        </section>
        <footer>Fuente: elaboración propia con base en datos del <a href="https://api.indec.gob.ar/" target="_blank" rel="noreferrer">Catálogo API-INDEC</a>. Licencia indicada por INDEC: Creative Commons CC BY-SA 4.0. <span>Series AR · EconSur · Versión 8.1</span></footer>
      </section>
    </main>
  );
}
