'use strict';

/**
 * Summit Sage — Shared content datasets. Unverified sample entries removed; founder records supplied by owner.
 * Testimonials, leaderboard, badges, blog posts, founders, gallery,
 * partners and press. Exposed on window.SS.*
 */
(function () {
  window.SS = window.SS || {};

  const U = function (id, w) {
    return (
      'https://images.unsplash.com/photo-' +
      id +
      '?auto=format&fit=crop&w=' +
      (w || 800) +
      '&q=70'
    );
  };

  window.SS.testimonials = [];

  window.SS.leaderboard = [];

  window.SS.badges = [
    { icon: 'fa-mountain-sun', name: 'First Summit', unlocked: true },
    { icon: 'fa-snowflake', name: 'Snow Walker', unlocked: true },
    { icon: 'fa-fire', name: 'Bonfire Nights', unlocked: true },
    { icon: 'fa-people-group', name: 'Trek Buddy', unlocked: true },
    { icon: 'fa-camera-retro', name: 'Trail Lens', unlocked: true },
    { icon: 'fa-medal', name: '5 Treks Club', unlocked: true },
    { icon: 'fa-ranking-star', name: 'Leaderboard Top 50', unlocked: false },
    { icon: 'fa-mountain', name: '5000m Club', unlocked: false },
    { icon: 'fa-hands-holding-circle', name: 'Ambassador', unlocked: false },
    { icon: 'fa-crown', name: 'Summit Tier', unlocked: false },
  ];

  window.SS.blog = [];

  window.SS.founders = [
  {
    "name": "Rupak Das",
    "role": "Founder, CEO & Marketing",
    "initials": "RD",
    "bio": "Leads the business, brand development and marketing of Summit Sage.",
    "image": "/images/founders/rupak-das.webp"
  },
  {
    "name": "Ayan Das",
    "role": "Co-founder & Operations",
    "initials": "AD",
    "bio": "Oversees trekking operations, coordination and logistical planning.",
    "image": "/images/founders/ayan-das.webp"
  },
  {
    "name": "Samrat Das",
    "role": "Co-founder & Social Media Manager",
    "initials": "SD",
    "bio": "Manages social media, digital storytelling and community communication.",
    "image": "/images/founders/samrat-das.webp"
  }
];

  window.SS.gallery = [];

  window.SS.partners = [];

  window.SS.press = [];

  window.SS.instagram = [];
})();
