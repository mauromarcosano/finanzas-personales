import React, { useState, useEffect } from 'react';

export const AVATAR_CATALOG = [
  { id: 'mauro', label: 'Mauro', src: '/avatars/mauro.jpg', bg: '#E5E7EB' },
  { id: 'luli', label: 'Luli', src: '/avatars/luli.jpg', bg: '#FCEEF1' },
  { id: 'cool', label: 'Cool', src: '/avatars/cool.jpg', bg: '#EAE6DF' },
  { id: 'chic', label: 'Chic', src: '/avatars/chic.jpg', bg: '#ECE8F8' },
  { id: 'astro', label: 'Música', src: '/avatars/astro.jpg', bg: '#E4EEF9' },
  { id: 'cat', label: 'Michi', src: '/avatars/cat.jpg', bg: '#F5EBE0' }
];

export const resolveUserAvatarId = (userOrObj) => {
  const validIds = new Set(AVATAR_CATALOG.map(a => a.id));
  if (userOrObj?.avatar && validIds.has(userOrObj.avatar)) {
    return userOrObj.avatar;
  }

  const rawUser = String(userOrObj?.username || userOrObj?.display_name || '').toLowerCase().trim();
  if (rawUser) {
    try {
      const saved = localStorage.getItem(`billetera_avatar_${rawUser}`);
      if (saved && validIds.has(saved)) return saved;
    } catch (_) {}
  }

  if (rawUser.includes('luli') || rawUser.includes('lourdes')) return 'luli';
  if (rawUser.includes('mauro')) return 'mauro';
  return 'cool';
};

export const getAvatarMeta = (avatarId) => {
  return AVATAR_CATALOG.find(a => a.id === avatarId) || AVATAR_CATALOG[0];
};

const UserAvatar = ({ user, avatarId: explicitId, size = 34, className = '', showRing = true }) => {
  const resolvedId = explicitId || resolveUserAvatarId(user);
  const meta = getAvatarMeta(resolvedId);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [meta.src]);

  const initial = (user?.display_name || user?.username || 'U').charAt(0).toUpperCase();

  if (imgError) {
    return (
      <span
        className={`user-avatar-fallback ${showRing ? 'user-avatar-ring' : ''} ${className}`.trim()}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          fontSize: `${Math.max(11, Math.round(size * 0.42))}px`
        }}
      >
        {initial}
      </span>
    );
  }

  return (
    <img
      src={meta.src}
      alt={user?.display_name || user?.username || meta.label}
      width={size}
      height={size}
      decoding="async"
      onError={() => setImgError(true)}
      className={`user-avatar-img ${showRing ? 'user-avatar-ring' : ''} ${className}`.trim()}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        background: meta.bg
      }}
    />
  );
};

export default UserAvatar;
