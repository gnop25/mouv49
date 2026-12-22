import React, { useEffect, useRef, useState, useMemo } from 'react';
import * as d3 from 'd3';
import {
  Activity,
  TrendingUp,
  Clock,
  Radio,
  CheckCircle2,
  AlertTriangle,
  Bus,
  Train,
  Layers,
  Filter,
  RefreshCw,
  BarChart2,
  PieChart
} from 'lucide-react';
import { CityId, TrafficDashboardData, TrafficHistoryPoint, RouteCategory } from '../types';

interface TrafficDashboardD3Props {
  cityId?: CityId;
  networkName?: string;
  darkMode: boolean;
}

export const TrafficDashboardD3: React.FC<TrafficDashboardD3Props> = ({
  cityId = 'angers',
  networkName = 'Irigo',
  darkMode,
}) => {
  const isAngers = cityId === 'angers';
  const hasTramOrMetro = ['angers', 'montpellier', 'nantes', 'paris', 'lemans', 'rennes'].includes(cityId);
  const tramCardTitle =
    cityId === 'angers'
      ? 'Tramways (A, B, C)'
      : cityId === 'montpellier'
      ? 'Tramways (1 à 5)'
      : cityId === 'nantes'
      ? 'Tramways (1 à 3)'
      : cityId === 'lemans'
      ? 'Tramways (T1, T2)'
      : cityId === 'rennes'
      ? 'Métro (a, b)'
      : cityId === 'paris'
      ? 'Tramways & Métro'
      : 'Rames Tramway';

  const seriesKeys = useMemo(() => {
    if (isAngers) {
      return [
        { key: 'tram', label: 'Tramway (A, B, C)', short: 'Tramways (A-C)', color: '#E30613' },
        { key: 'majeure', label: 'Lignes Majeures (1-4)', short: 'Majeures (1-4)', color: '#008E8C' },
        { key: 'proximite', label: 'Lignes de Proximité (6-12)', short: 'Proximité (6-12)', color: '#8DC63F' },
        { key: 'circulaire', label: 'Ligne Circulaire (5)', short: 'Circulaire (5)', color: '#0072BC' },
        { key: 'express', label: 'Lignes Express (E20-E25)', short: 'Express', color: '#F7931E' },
        { key: 'suburbaine', label: 'Lignes Suburbaines', short: 'Suburbaines', color: '#662D91' },
      ];
    }
    const busLabel =
      cityId === 'nantes'
        ? 'Busway, Chronobus & Bus'
        : cityId === 'aleop'
        ? 'Cars régionaux Aléop'
        : `Bus ${networkName}`;
    const list: { key: string; label: string; short: string; color: string }[] = [];
    if (hasTramOrMetro) {
      list.push({
        key: 'tram',
        label: tramCardTitle,
        short: tramCardTitle,
        color: '#E30613',
      });
    }
    list.push({
      key: 'busOnly',
      label: busLabel,
      short: busLabel,
      color: '#008E8C',
    });
    return list;
  }, [isAngers, cityId, networkName, hasTramOrMetro, tramCardTitle]);

  const [data, setData] = useState<TrafficDashboardData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [timeWindow, setTimeWindow] = useState<'all' | '4h' | '2h'>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  useEffect(() => {
    setSelectedCategory('all');
  }, [cityId]);

  const svgAreaRef = useRef<SVGSVGElement | null>(null);
  const svgBarRef = useRef<SVGSVGElement | null>(null);
  const svgDonutRef = useRef<SVGSVGElement | null>(null);

  // Fetch traffic history data
  const loadData = async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/gtfs/traffic-history?city=${encodeURIComponent(cityId)}`);
      if (!res.ok) throw new Error('Impossible de charger les statistiques de trafic');
      const json: TrafficDashboardData = await res.json();
      setData(json);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Erreur lors du chargement des statistiques');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 30000); // refresh every 30s
    return () => clearInterval(interval);
  }, [cityId]);

  // Filter history based on timeWindow
  const filteredHistory = useMemo(() => {
    if (!data?.history) return [];
    if (timeWindow === '2h') return data.history.slice(-8);
    if (timeWindow === '4h') return data.history.slice(-16);
    return data.history;
  }, [data, timeWindow]);

  // 1. D3 Multi-Series Area / Line Chart
  useEffect(() => {
    if (!svgAreaRef.current || filteredHistory.length === 0) return;

    const svg = d3.select(svgAreaRef.current);
    svg.selectAll('*').remove();

    const container = svgAreaRef.current.parentElement;
    const width = container?.clientWidth || 700;
    const height = 320;
    const margin = { top: 25, right: 30, bottom: 45, left: 45 };
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', '100%').attr('height', height);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    // X scale (time)
    const xScale = d3.scaleTime()
      .domain(d3.extent(filteredHistory, d => new Date(d.timestamp)) as [Date, Date])
      .range([0, innerWidth]);

    // Y scale (vehicle counts)
    const maxY = d3.max(filteredHistory, d => d.total) || 20;
    const yScale = d3.scaleLinear()
      .domain([0, maxY * 1.15])
      .range([innerHeight, 0])
      .nice();

    // Grid lines
    g.append('g')
      .attr('class', 'grid')
      .attr('opacity', darkMode ? 0.15 : 0.08)
      .call(
        d3.axisLeft(yScale)
          .tickSize(-innerWidth)
          .tickFormat(() => '')
      );

    // X Axis
    const xAxis = d3.axisBottom(xScale)
      .ticks(Math.min(filteredHistory.length, 6))
      .tickFormat(d => d3.timeFormat('%H:%M')(d as Date));

    g.append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(xAxis)
      .attr('color', darkMode ? '#94a3b8' : '#64748b')
      .selectAll('text')
      .style('font-size', '11px')
      .style('font-family', 'sans-serif');

    // Y Axis
    const yAxis = d3.axisLeft(yScale).ticks(5);
    g.append('g')
      .call(yAxis)
      .attr('color', darkMode ? '#94a3b8' : '#64748b')
      .selectAll('text')
      .style('font-size', '11px')
      .style('font-family', 'sans-serif');

    // Gradients for area fills
    const defs = svg.append('defs');
    seriesKeys.forEach(s => {
      const grad = defs.append('linearGradient')
        .attr('id', `area-grad-${s.key}`)
        .attr('x1', '0%').attr('y1', '0%')
        .attr('x2', '0%').attr('y2', '100%');
      grad.append('stop').attr('offset', '0%').attr('stop-color', s.color).attr('stop-opacity', 0.28);
      grad.append('stop').attr('offset', '100%').attr('stop-color', s.color).attr('stop-opacity', 0.0);
    });

    // Total area (network total)
    const totalArea = d3.area<TrafficHistoryPoint>()
      .x(d => xScale(new Date(d.timestamp)))
      .y0(innerHeight)
      .y1(d => yScale(d.total))
      .curve(d3.curveMonotoneX);

    const totalLine = d3.line<TrafficHistoryPoint>()
      .x(d => xScale(new Date(d.timestamp)))
      .y(d => yScale(d.total))
      .curve(d3.curveMonotoneX);

    // Base background gradient for total vehicles
    const totalGrad = defs.append('linearGradient')
      .attr('id', 'total-grad')
      .attr('x1', '0%').attr('y1', '0%')
      .attr('x2', '0%').attr('y2', '100%');
    totalGrad.append('stop').attr('offset', '0%').attr('stop-color', '#14b8a6').attr('stop-opacity', 0.25);
    totalGrad.append('stop').attr('offset', '100%').attr('stop-color', '#14b8a6').attr('stop-opacity', 0.02);

    g.append('path')
      .datum(filteredHistory)
      .attr('fill', 'url(#total-grad)')
      .attr('d', totalArea);

    g.append('path')
      .datum(filteredHistory)
      .attr('fill', 'none')
      .attr('stroke', '#0d9488')
      .attr('stroke-width', 2.8)
      .attr('d', totalLine);

    // Individual category lines
    const getSeriesVal = (pt: TrafficHistoryPoint, key: string) =>
      key === 'busOnly' ? Math.max(0, (pt.total || 0) - (pt.tram || 0)) : ((pt as any)[key] || 0);

    seriesKeys.forEach(s => {
      if (selectedCategory !== 'all' && selectedCategory !== s.key) return;

      const lineGen = d3.line<TrafficHistoryPoint>()
        .x(d => xScale(new Date(d.timestamp)))
        .y(d => yScale(getSeriesVal(d, s.key)))
        .curve(d3.curveMonotoneX);

      g.append('path')
        .datum(filteredHistory)
        .attr('fill', 'none')
        .attr('stroke', s.color)
        .attr('stroke-width', selectedCategory === s.key ? 3.5 : 2)
        .attr('stroke-dasharray', selectedCategory === s.key ? 'none' : '4, 2')
        .attr('d', lineGen);

      // Data dots on points
      g.selectAll(`.dot-${s.key}`)
        .data(filteredHistory)
        .enter()
        .append('circle')
        .attr('cx', d => xScale(new Date(d.timestamp)))
        .attr('cy', d => yScale(getSeriesVal(d, s.key)))
        .attr('r', selectedCategory === s.key ? 4.5 : 2.5)
        .attr('fill', s.color)
        .attr('stroke', darkMode ? '#0f172a' : '#ffffff')
        .attr('stroke-width', 1.5);
    });

    // Hover interactive vertical cursor
    const focusLine = g.append('line')
      .attr('y1', 0)
      .attr('y2', innerHeight)
      .attr('stroke', darkMode ? '#94a3b8' : '#64748b')
      .attr('stroke-width', 1.5)
      .attr('stroke-dasharray', '3,3')
      .style('opacity', 0);

    const tooltip = d3.select(container).select('.d3-chart-tooltip');

    const bisectDate = d3.bisector<TrafficHistoryPoint, Date>(d => new Date(d.timestamp)).left;

    svg.append('rect')
      .attr('transform', `translate(${margin.left},${margin.top})`)
      .attr('width', innerWidth)
      .attr('height', innerHeight)
      .attr('fill', 'none')
      .attr('pointer-events', 'all')
      .on('mousemove', function(event) {
        const [xPos] = d3.pointer(event);
        const xDate = xScale.invert(xPos);
        const idx = bisectDate(filteredHistory, xDate, 1);
        const d0 = filteredHistory[idx - 1];
        const d1 = filteredHistory[idx];
        const d = !d0 ? d1 : !d1 ? d0 : (xDate.getTime() - d0.timestamp > d1.timestamp - xDate.getTime() ? d1 : d0);

        if (!d) return;

        const currentX = xScale(new Date(d.timestamp));
        focusLine.attr('x1', currentX).attr('x2', currentX).style('opacity', 1);

        const rowsHtml = seriesKeys
          .map(
            (s) => `
              <div class="flex items-center justify-between gap-3">
                <span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full" style="background:${s.color}"></span>${s.short} :</span>
                <span class="font-bold">${getSeriesVal(d, s.key)}</span>
              </div>`
          )
          .join('');

        tooltip
          .style('opacity', 1)
          .style('left', `${currentX + margin.left + 15}px`)
          .style('top', `45px`)
          .html(`
            <div class="font-bold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-700 pb-1 mb-1.5 flex justify-between gap-3">
              <span>Heure : ${d.timeLabel}</span>
              <span class="text-teal-600 font-extrabold">${d.total} véhicules</span>
            </div>
            <div class="space-y-1 text-[11px]">
              ${rowsHtml}
              <div class="pt-1 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between text-emerald-600 dark:text-emerald-400 font-bold">
                <span>Ponctualité :</span>
                <span>${d.onTimePercent}%</span>
              </div>
            </div>
          `);
      })
      .on('mouseleave', function() {
        focusLine.style('opacity', 0);
        tooltip.style('opacity', 0);
      });

  }, [filteredHistory, darkMode, selectedCategory, seriesKeys]);

  // 2. D3 Bar Chart: Active Fleet Per Line
  useEffect(() => {
    if (!svgBarRef.current || !data?.topLines || data.topLines.length === 0) return;

    const svg = d3.select(svgBarRef.current);
    svg.selectAll('*').remove();

    const container = svgBarRef.current.parentElement;
    const width = container?.clientWidth || 380;
    const height = 240;
    const margin = { top: 15, right: 35, bottom: 25, left: 45 };
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', '100%').attr('height', height);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const topLines = data.topLines.slice(0, 8);

    const yScale = d3.scaleBand()
      .domain(topLines.map(d => d.shortName))
      .range([0, innerHeight])
      .padding(0.28);

    const maxCount = d3.max(topLines, d => d.count) || 15;
    const xScale = d3.scaleLinear()
      .domain([0, maxCount * 1.2])
      .range([0, innerWidth]);

    // Y Axis (Line Badges)
    g.append('g')
      .call(d3.axisLeft(yScale))
      .attr('color', darkMode ? '#94a3b8' : '#64748b')
      .selectAll('text')
      .style('font-weight', 'bold')
      .style('font-size', '12px');

    // Bars
    g.selectAll('.bar')
      .data(topLines)
      .enter()
      .append('rect')
      .attr('class', 'bar')
      .attr('y', d => yScale(d.shortName) || 0)
      .attr('height', yScale.bandwidth())
      .attr('x', 0)
      .attr('width', d => xScale(d.count))
      .attr('fill', d => d.color || '#008E8C')
      .attr('rx', 5);

    // Bar Labels (Count + Punctuality)
    g.selectAll('.bar-label')
      .data(topLines)
      .enter()
      .append('text')
      .attr('x', d => xScale(d.count) + 6)
      .attr('y', d => (yScale(d.shortName) || 0) + yScale.bandwidth() / 2 + 4)
      .text(d => `${d.count} veh (${d.punctuality}%)`)
      .attr('fill', darkMode ? '#cbd5e1' : '#334155')
      .style('font-size', '10px')
      .style('font-weight', 'bold');

  }, [data?.topLines, darkMode]);

  // 3. D3 Donut Chart: Network Punctuality Rate
  useEffect(() => {
    if (!svgDonutRef.current || !data?.networkPunctuality) return;

    const svg = d3.select(svgDonutRef.current);
    svg.selectAll('*').remove();

    const size = 180;
    const radius = size / 2;
    const innerRadius = radius * 0.68;

    svg.attr('viewBox', `0 0 ${size} ${size}`).attr('width', size).attr('height', size);

    const g = svg.append('g').attr('transform', `translate(${radius},${radius})`);

    const p = data.networkPunctuality;
    const donutData = [
      { label: 'À l’heure', value: p.onTime || 10, color: '#10b981' },
      { label: 'En retard', value: p.delayed || 1, color: '#ef4444' },
      { label: 'En avance', value: p.early || 0, color: '#f59e0b' },
    ];

    const pie = d3.pie<any>().value(d => d.value).sort(null);
    const arc = d3.arc<any>().innerRadius(innerRadius).outerRadius(radius - 5).cornerRadius(4);

    g.selectAll('path')
      .data(pie(donutData))
      .enter()
      .append('path')
      .attr('d', arc)
      .attr('fill', d => d.data.color)
      .attr('stroke', darkMode ? '#0f172a' : '#ffffff')
      .attr('stroke-width', 2);

    // Center rate text
    const totalPunctuality = (p.onTime || 0) + (p.delayed || 0) + (p.early || 0);
    const punctualityRate = p.rate != null ? p.rate : (totalPunctuality > 0 ? Math.round(((p.onTime + p.early) / totalPunctuality) * 100) : 96);

    g.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '-0.1em')
      .attr('fill', darkMode ? '#ffffff' : '#0f172a')
      .style('font-size', '24px')
      .style('font-weight', '900')
      .text(`${punctualityRate}%`);

    g.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '1.4em')
      .attr('fill', darkMode ? '#94a3b8' : '#64748b')
      .style('font-size', '10px')
      .style('font-weight', 'bold')
      .text('À L’HEURE');

  }, [data?.networkPunctuality, darkMode]);

  return (
    <div className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 overflow-x-hidden box-border">
      
      {/* Dashboard Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-white/[0.08]">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-[20px] bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center shadow-xs border border-teal-500/20">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2 tracking-tight">
              Statistiques du Trafic · {networkName}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Évolution du nombre de véhicules actifs sur le réseau {networkName}
            </p>
          </div>
        </div>

        {/* Time filters as refined rounded-full pills & Reload */}
        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 bg-slate-100/90 dark:bg-white/[0.05] rounded-full text-xs font-semibold border border-slate-200/60 dark:border-white/[0.08] backdrop-blur-md">
            <button
              onClick={() => setTimeWindow('2h')}
              className={`px-3.5 py-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                timeWindow === '2h'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-bold shadow-md scale-[1.02]'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              2h
            </button>
            <button
              onClick={() => setTimeWindow('4h')}
              className={`px-3.5 py-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                timeWindow === '4h'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-bold shadow-md scale-[1.02]'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              4h
            </button>
            <button
              onClick={() => setTimeWindow('all')}
              className={`px-3.5 py-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                timeWindow === 'all'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-bold shadow-md scale-[1.02]'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Historique complet
            </button>
          </div>

          <button
            onClick={loadData}
            disabled={loading}
            className="p-2.5 rounded-full bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200/60 dark:border-white/[0.08] transition-all cursor-pointer"
            title="Actualiser les données"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-teal-600' : ''}`} />
          </button>
        </div>
      </div>

      {/* KPI Cards Row */}
      {data && (
        <>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          
          {/* Card 1: Flotte en circulation */}
          <div className="bg-white/90 dark:bg-white/[0.03] p-4 sm:p-5 rounded-[22px] border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl shadow-xs dark:shadow-xl flex flex-col justify-between">
            <span
              className="text-slate-500 dark:text-[#9CA3AF] uppercase font-bold block"
              style={{ fontSize: '0.85rem', letterSpacing: '0.5px' }}
            >
              Flotte en circulation
            </span>
            <div className="flex items-baseline gap-2 mt-2">
              <span className="font-bold tabular-nums text-[#10B981]" style={{ fontSize: '2rem' }}>
                {data.current?.total ?? 0}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold">véhicules</span>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block mt-1.5">
              {hasTramOrMetro
                ? `${data.current?.tram || 0} trams · ${Math.max(0, (data.current?.total || 0) - (data.current?.tram || 0))} bus`
                : `Réseau bus ${networkName}`}
            </span>
          </div>

          {/* Card 2: Taux de Ponctualité */}
          <div className="bg-white/90 dark:bg-white/[0.03] p-4 sm:p-5 rounded-[22px] border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl shadow-xs dark:shadow-xl flex flex-col justify-between">
            <span
              className="text-slate-500 dark:text-[#9CA3AF] uppercase font-bold block"
              style={{ fontSize: '0.85rem', letterSpacing: '0.5px' }}
            >
              Taux de Ponctualité
            </span>
            <div className="flex items-baseline gap-2 mt-2">
              <span className="font-bold tabular-nums text-[#10B981]" style={{ fontSize: '2rem' }}>
                {data.networkPunctuality?.rate ?? 100}%
              </span>
              <span className="text-xs text-emerald-500 font-semibold">à l'heure</span>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block mt-1.5">
              {data.networkPunctuality?.delayed || 0} véhicules avec retard &gt; 2m
            </span>
          </div>

          {/* Card 3: Bus / Lignes Majeures */}
          <div className="bg-white/90 dark:bg-white/[0.03] p-4 sm:p-5 rounded-[22px] border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl shadow-xs dark:shadow-xl flex flex-col justify-between">
            <span
              className="text-slate-500 dark:text-[#9CA3AF] uppercase font-bold block"
              style={{ fontSize: '0.85rem', letterSpacing: '0.5px' }}
            >
              {isAngers ? 'Lignes Majeures (1-4)' : `Bus ${networkName}`}
            </span>
            <div className="flex items-baseline gap-2 mt-2">
              <span className="font-bold tabular-nums text-teal-600 dark:text-teal-400" style={{ fontSize: '2rem' }}>
                {isAngers
                  ? (data.current?.majeure || 0)
                  : Math.max(0, (data.current?.total || 0) - (data.current?.tram || 0))}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold">bus actifs</span>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block mt-1.5">
              {isAngers ? 'Fréquence ~6 à 10 min' : `Réseau ${networkName}`}
            </span>
          </div>

          {/* Card 4: Tramways (adapted per city) or Lignes actives */}
          <div className="bg-white/90 dark:bg-white/[0.03] p-4 sm:p-5 rounded-[22px] border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl shadow-xs dark:shadow-xl flex flex-col justify-between">
            <span
              className="text-slate-500 dark:text-[#9CA3AF] uppercase font-bold block"
              style={{ fontSize: '0.85rem', letterSpacing: '0.5px' }}
            >
              {hasTramOrMetro ? tramCardTitle : 'Lignes en service'}
            </span>
            <div className="flex items-baseline gap-2 mt-2">
              <span className="font-bold tabular-nums text-rose-600 dark:text-rose-400" style={{ fontSize: '2rem' }}>
                {hasTramOrMetro ? (data.current?.tram || 0) : (data.topLines?.length || 0)}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold">
                {hasTramOrMetro ? 'rames actives' : 'lignes'}
              </span>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block mt-1.5">
              {hasTramOrMetro ? 'En circulation' : `Offre ${networkName}`}
            </span>
          </div>

        </div>

        {/* Enriched secondary metrics: Avg wait time & Distance traveled */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mt-3 sm:mt-4">
          <div className="bg-white/90 dark:bg-white/[0.03] px-5 py-3.5 rounded-[20px] border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl flex items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Temps d’attente moyen estimé
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Calculé sur l’offre active ({data.topLines?.length || 0} lignes)
              </span>
            </div>
            <span className="text-2xl font-black tabular-nums text-cyan-600 dark:text-cyan-400 shrink-0">
              {(() => {
                const activeCount = Math.max(1, data.current?.total || 0);
                const lineCount = Math.max(1, data.topLines?.length || 6);
                const avgFreqMin = Math.max(4, Math.min(24, Math.round((lineCount * 14) / activeCount)));
                return `${Math.max(2, Math.round(avgFreqMin / 2))} min`;
              })()}
            </span>
          </div>

          <div className="bg-white/90 dark:bg-white/[0.03] px-5 py-3.5 rounded-[20px] border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl flex items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Distance estimée parcourue (flotte / h)
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Base vitesse commerciale moyenne ({hasTramOrMetro ? 'tram & bus' : 'bus'})
              </span>
            </div>
            <span className="text-2xl font-black tabular-nums text-sky-600 dark:text-sky-400 shrink-0">
              {Math.round(((data.current?.tram || 0) * 21 + Math.max(0, (data.current?.total || 0) - (data.current?.tram || 0)) * 17)).toLocaleString('fr-FR')} km
            </span>
          </div>
        </div>
        </>
      )}

      {/* Main D3 Area Chart: Vehicles by Category Over Time */}
      <div className="bg-white/90 dark:bg-white/[0.03] rounded-[24px] p-5 sm:p-6 border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl shadow-sm dark:shadow-2xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Évolution du Nombre de Véhicules · {networkName}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Survolez le graphique pour explorer les comptages précis par mode
            </p>
          </div>

          {/* City-adapted Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs font-semibold scrollbar-none">
            <button
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1 rounded-full transition-all duration-200 whitespace-nowrap cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-md font-bold'
                  : 'bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-white/10'
              }`}
            >
              Tous
            </button>
            {seriesKeys.map((s) => (
              <button
                key={s.key}
                onClick={() => setSelectedCategory(s.key)}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-full transition-all duration-200 whitespace-nowrap cursor-pointer ${
                  selectedCategory === s.key
                    ? 'text-white shadow-md font-bold'
                    : 'bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-white/10'
                }`}
                style={selectedCategory === s.key ? { backgroundColor: s.color } : undefined}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} /> {s.short}
              </button>
            ))}
          </div>
        </div>

        {/* SVG Container with absolute tooltip */}
        <div className="relative w-full overflow-hidden">
          <svg ref={svgAreaRef} className="w-full select-none" />
          <div
            className="d3-chart-tooltip pointer-events-none absolute z-20 p-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 text-xs transition-opacity duration-150"
            style={{ opacity: 0 }}
          />
        </div>

        {/* Chart Legend */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-full bg-teal-600" /> Total réseau
            </span>
            {seriesKeys.map((s) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className="w-3 h-1 rounded-full" style={{ backgroundColor: s.color }} /> {s.short}
              </span>
            ))}
          </div>
          <span className="text-[11px] font-mono">Dernière mise à jour: {new Date().toLocaleTimeString('fr-FR')}</span>
        </div>
      </div>

      {/* Row of Secondary D3 Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* D3 Bar Chart: Active Vehicles Per Line */}
        <div className="lg:col-span-2 bg-white/90 dark:bg-white/[0.03] rounded-[24px] p-5 sm:p-6 border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl shadow-sm dark:shadow-2xl space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Répartition des Rames et Bus par Ligne Active
            </h3>
            <span className="text-xs text-slate-400 font-medium">Top lignes</span>
          </div>
          <div className="w-full">
            <svg ref={svgBarRef} className="w-full" />
          </div>
        </div>

        {/* D3 Donut Chart: On-Time Performance */}
        <div className="bg-white/90 dark:bg-white/[0.03] rounded-[24px] p-5 sm:p-6 border border-slate-200/80 dark:border-white/[0.08] backdrop-blur-xl shadow-sm dark:shadow-2xl flex flex-col justify-between space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <PieChart className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Ponctualité Globale du Réseau
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Rapport entre véhicules à l’heure (&lt;2 min) et véhicules retardés
            </p>
          </div>

          <div className="flex items-center justify-center py-2">
            <svg ref={svgDonutRef} />
          </div>

          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> À l’heure :
              </span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {data?.networkPunctuality.onTime || 0} véhicules
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500" /> Retard &gt; 2 min :
              </span>
              <span className="font-bold text-red-600 tabular-nums">
                {data?.networkPunctuality.delayed || 0} véhicules
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Avance :
              </span>
              <span className="font-bold text-amber-600 tabular-nums">
                {data?.networkPunctuality.early || 0} véhicules
              </span>
            </div>
          </div>
        </div>

      </div>

    </div>
  );
};
