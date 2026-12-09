import React, { useState, useEffect, useCallback } from 'react';
import { Sparkles, X, RefreshCw, Lightbulb, AlertTriangle, CheckCircle, TrendingUp } from 'lucide-react';
import { API_BASE } from '../../config';

const AiModal = ({
  isOpen,
  onClose,
  monthName,
  totalMes,
  totalTarjeta,
  mayorGasto,
  chartData,
  gastos
}) => {
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [error, setError] = useState(null);

  const fetchAnalysis = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/ai/opinion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: monthName,
          totalMes,
          totalTarjeta,
          mayorGasto,
          categorias: chartData.map(c => ({ name: c.name, value: c.value, pct: parseFloat(c.pct.toFixed(1)) })),
          topGastos: gastos
        })
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || errJson?.details || 'Error al comunicarse con el servidor.');
      }

      const data = await res.json();
      setAnalysis(data);
    } catch (err) {
      console.error('Error fetching AI analysis:', err);
      setError(err.message || 'Hubo un problema al conectar con el servidor.');
    } finally {
      setLoading(false);
    }
  }, [monthName, totalMes, totalTarjeta, mayorGasto, chartData, gastos]);

  useEffect(() => {
    if (isOpen && !analysis && !loading && !error) {
      fetchAnalysis();
    }
  }, [isOpen, analysis, loading, error, fetchAnalysis]);

  if (!isOpen) return null;

  const getStatusBadge = (diag) => {
    switch (diag) {
      case 'excelente':
        return {
          label: 'Finanzas Saludables',
          icon: <CheckCircle size={13} color="#4ADE80" />,
          bg: 'rgba(34, 197, 94, 0.12)',
          color: '#4ADE80'
        };
      case 'atencion':
        return {
          label: 'Alerta de Gastos',
          icon: <AlertTriangle size={13} color="#F87171" />,
          bg: 'rgba(239, 68, 68, 0.12)',
          color: '#F87171'
        };
      default:
        return {
          label: 'Equilibrio Moderado',
          icon: <TrendingUp size={13} color="#FBBF24" />,
          bg: 'rgba(245, 158, 11, 0.12)',
          color: '#FBBF24'
        };
    }
  };

  const badge = analysis ? getStatusBadge(analysis.diagnostico) : null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        onClick={e => e.stopPropagation()}
        style={{ maxWidth: '580px' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Sparkles size={17} color="#A1A1AA" />
            <div>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0 }}>
                Análisis Financiero IA
              </h2>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Resumen de {monthName}
              </div>
            </div>
          </div>
          <button type="button" className="icon-btn compact" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {loading ? (
          <div className="ai-loading-container">
            <div className="ai-spinner">
              <Sparkles size={22} color="#A1A1AA" className="spin" />
            </div>
            <div className="ai-loading-text">
              <h4>Analizando movimientos...</h4>
              <p>Revisando tus categorías y consumos de {monthName}.</p>
            </div>
          </div>
        ) : error ? (
          <div className="ai-error-container">
            <AlertTriangle size={28} color="#F87171" style={{ marginBottom: '0.65rem' }} />
            <p style={{ fontSize: '0.85rem' }}>{error}</p>
            <button type="button" className="secondary" onClick={fetchAnalysis} style={{ marginTop: '0.85rem' }}>
              <RefreshCw size={13} /> Reintentar
            </button>
          </div>
        ) : analysis ? (
          <div>
            <div className="ai-summary-header">
              {badge && (
                <div className="ai-status-badge" style={{ backgroundColor: badge.bg, color: badge.color }}>
                  {badge.icon}
                  <span>{badge.label}</span>
                </div>
              )}
              <h3 className="ai-analysis-title">{analysis.titulo}</h3>
            </div>

            <div className="ai-narrative-box">
              <p>{analysis.opinion}</p>
            </div>

            {analysis.destacados && analysis.destacados.length > 0 && (
              <div className="ai-highlights-section">
                <div className="card-title" style={{ marginBottom: '0.45rem' }}>Puntos destacados</div>
                <div className="ai-highlights-list">
                  {analysis.destacados.map((item, idx) => (
                    <div className="ai-highlight-item" key={idx}>
                      {item}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {analysis.tip && (
              <div className="ai-tip-card">
                <div className="ai-tip-icon">
                  <Lightbulb size={16} color="#A1A1AA" />
                </div>
                <div>
                  <div className="card-title" style={{ marginBottom: '0.2rem' }}>Tip sugerido</div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-main)', lineHeight: 1.45 }}>
                    "{analysis.tip}"
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : null}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.25rem', paddingTop: '0.9rem', borderTop: '1px solid var(--border-subtle)' }}>
          <button
            type="button"
            className="secondary"
            onClick={fetchAnalysis}
            disabled={loading}
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            {loading ? 'Analizando...' : 'Volver a analizar'}
          </button>

          <button type="button" className="primary" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};

export default AiModal;
