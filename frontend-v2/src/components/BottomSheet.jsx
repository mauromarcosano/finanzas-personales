import React, { useRef, useState, useEffect } from 'react';

const BottomSheet = ({ onClose, className = '', style = {}, children }) => {
  const sheetRef = useRef(null);
  const dragRef = useRef({ active: false, startY: 0, startX: 0, startTime: 0, fromHandle: false });
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const dragYRef = useRef(0);
  useEffect(() => {
    dragYRef.current = dragY;
  }, [dragY]);

  const triggerClose = () => {
    setIsClosing(true);
    setDragY(window.innerHeight || 700);
    setTimeout(() => {
      onClose();
    }, 180);
  };

  const finishDrag = (currentY) => {
    const elapsed = Math.max(1, Date.now() - dragRef.current.startTime);
    const velocity = currentY / elapsed;
    dragRef.current.active = false;
    setIsDragging(false);

    if (currentY > 90 || (currentY > 40 && velocity > 0.45)) {
      triggerClose();
    } else {
      setDragY(0);
    }
  };

  // Pointer events on drag handle (works with both mouse in simulator and touch on iPhone)
  const handlePointerDown = (e) => {
    if (e.button && e.button !== 0) return;
    dragRef.current = {
      active: true,
      startY: e.clientY,
      startX: e.clientX,
      startTime: Date.now(),
      fromHandle: true
    };
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (_) {}
  };

  const handlePointerMove = (e) => {
    if (!dragRef.current.active || !dragRef.current.fromHandle) return;
    const dy = Math.max(0, e.clientY - dragRef.current.startY);
    setDragY(dy);
  };

  const handlePointerUp = () => {
    if (!dragRef.current.active || !dragRef.current.fromHandle) return;
    finishDrag(dragYRef.current);
  };

  // Touch events on sheet body when scrolled to top
  const handleTouchStart = (e) => {
    if (dragRef.current.active || e.touches.length !== 1) return;
    const el = sheetRef.current;
    if (!el || el.scrollTop > 0) return;
    dragRef.current = {
      active: false,
      startY: e.touches[0].clientY,
      startX: e.touches[0].clientX,
      startTime: Date.now(),
      fromHandle: false
    };
  };

  const handleTouchMove = (e) => {
    if (dragRef.current.fromHandle || e.touches.length !== 1) return;
    const el = sheetRef.current;
    const dy = e.touches[0].clientY - dragRef.current.startY;
    const dx = Math.abs(e.touches[0].clientX - dragRef.current.startX);

    if (!dragRef.current.active) {
      if (el && el.scrollTop <= 0 && dy > 10 && dy > dx * 1.2) {
        dragRef.current.active = true;
        dragRef.current.startY = e.touches[0].clientY;
        dragRef.current.startTime = Date.now();
        setIsDragging(true);
      }
      return;
    }

    const clamped = Math.max(0, e.touches[0].clientY - dragRef.current.startY);
    setDragY(clamped);
    if (clamped > 0 && e.cancelable) {
      e.preventDefault();
    }
  };

  const handleTouchEnd = () => {
    if (!dragRef.current.active || dragRef.current.fromHandle) return;
    finishDrag(dragYRef.current);
  };

  const overlayOpacity = isClosing ? 0 : Math.max(0.18, 1 - dragY / 360);

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
      style={{
        opacity: overlayOpacity,
        transition: isDragging ? 'none' : 'opacity 0.18s ease'
      }}
    >
      <div
        ref={sheetRef}
        className={`modal-content ${className}`.trim()}
        onClick={e => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          ...style,
          transform: dragY > 0 || isClosing ? `translateY(${dragY}px)` : undefined,
          transition: isDragging ? 'none' : 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)'
        }}
      >
        <div
          className="sheet-drag-handle mobile-only"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          role="button"
          tabIndex={-1}
          aria-label="Deslizar hacia abajo para cerrar"
        >
          <span className="sheet-drag-pill" />
        </div>
        {children}
      </div>
    </div>
  );
};

export default BottomSheet;
