'use strict';

/**
 * Summit Sage — Universal form handling
 * Any <form data-form="contact|registration|corporate|community|ambassador|review">
 * posts to /api/contact; <form data-form="newsletter"> posts to /api/subscribe.
 * Handles validation, honeypot, loading state and success/error messaging,
 * plus a celebratory scratch-card reward after a trek registration.
 */
(function () {
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function status(form, msg, type) {
    let el = form.querySelector('.form-status');
    if (!el) {
      el = document.createElement('div');
      el.className = 'form-status';
      form.appendChild(el);
    }
    el.textContent = msg;
    el.className = 'form-status show ' + (type || '');
  }

  function loading(btn, on, original) {
    if (!btn) return;
    btn.disabled = on;
    btn.innerHTML = on
      ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Sending…'
      : original;
  }

  function collect(form) {
    const data = {};
    form.querySelectorAll('input, textarea, select').forEach(function (el) {
      if (!el.name) return;
      if (el.type === 'checkbox') {
        if (el.checked) data[el.name] = (data[el.name] ? data[el.name] + ', ' : '') + (el.value || 'yes');
      } else if (el.type === 'radio') {
        if (el.checked) data[el.name] = el.value;
      } else {
        data[el.name] = el.value.trim();
      }
    });
    return data;
  }

  function scratchReward() {
    const modal = document.getElementById('rewardModal');
    if (!modal) return;
    modal.classList.add('open');
    const codes = ['SUMMIT200', 'TRAIL10', 'FIRSTPEAK', 'SAGE300'];
    const code = codes[Math.floor(Math.random() * codes.length)];
    const el = modal.querySelector('[data-reward-code]');
    if (el) el.textContent = code;
  }

  async function handle(form, e) {
    e.preventDefault();
    const type = form.getAttribute('data-form');
    const btn = form.querySelector('[type="submit"]');
    const original = btn ? btn.innerHTML : '';
    const data = collect(form);

    // Honeypot.
    if (data.website) {
      form.reset();
      status(form, '✓ Thank you! Your request has been received.', 'success');
      return;
    }

    // Basic validation.
    if (type === 'newsletter') {
      if (!EMAIL_RE.test(data.email || '')) {
        status(form, 'Please enter a valid email address.', 'error');
        return;
      }
    } else {
      if (!data.name || data.name.length < 2) {
        status(form, 'Please enter your name.', 'error');
        return;
      }
      if (!EMAIL_RE.test(data.email || '')) {
        status(form, 'Please enter a valid email address.', 'error');
        return;
      }
    }

    const endpoint = type === 'newsletter' ? '/api/subscribe' : '/api/contact';
    if (type && type !== 'newsletter') data.formType = type;

    loading(btn, true, original);
    status(form, 'Sending your request…', 'loading');

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const result = await res.json().catch(function () {
        return {};
      });
      if (!res.ok || !result.ok) {
        const m =
          (result.errors && result.errors.join(' ')) ||
          result.error ||
          'We could not send your request. Please try again.';
        throw new Error(m);
      }
      form.reset();
      const success =
        type === 'registration'
          ? '✓ You’re in! Check your email & WhatsApp for confirmation.'
          : type === 'newsletter'
          ? '✓ Subscribed! Watch your inbox for the next expedition.'
          : '✓ Thank you! We’ll get back to you shortly.';
      status(form, success, 'success');
      if (type === 'registration') scratchReward();
    } catch (err) {
      status(
        form,
        err.message ||
          'Sorry, we could not send your request right now. Please WhatsApp us instead.',
        'error'
      );
    } finally {
      loading(btn, false, original);
    }
  }

  function wireForms(root) {
    (root || document).querySelectorAll('form[data-form]').forEach(function (form) {
      if (form._wired) return;
      form._wired = true;
      form.addEventListener('submit', function (e) {
        handle(form, e);
      });
      // Clear invalid state on input.
      form.querySelectorAll('.control').forEach(function (el) {
        el.addEventListener('input', function () {
          el.classList.remove('invalid');
        });
      });
    });
  }

  // Exposed so dynamically-injected forms (trek detail, quiz) can be wired.
  window.SS = window.SS || {};
  window.SS.wireForms = wireForms;

  // ── Pay now & Book (PhonePe) ────────────────────────────────────────────────
  function inr(paise) {
    if (window.SS && typeof window.SS.fmtINR === 'function') return window.SS.fmtINR(paise);
    return '₹' + Number(paise || 0).toLocaleString('en-IN');
  }

  function payModal(summary, onConfirm) {
    var existing = document.getElementById('payModal');
    if (existing) existing.remove();
    var m = document.createElement('div');
    m.className = 'modal open';
    m.id = 'payModal';
    m.setAttribute('aria-hidden', 'false');
    m.innerHTML =
      '<div class="modal-box" style="max-width:420px;padding:28px;text-align:center">' +
      '<button class="modal-close" type="button" data-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button>' +
      '<div style="font-size:2rem;color:var(--orange);margin-bottom:6px"><i class="fa-solid fa-indian-rupee-sign"></i></div>' +
      '<h2 style="font-size:1.25rem;margin-bottom:4px">Confirm & pay</h2>' +
      '<p class="muted" style="margin:0 0 16px;font-size:.9rem">' + summary.trek + '</p>' +
      '<div style="text-align:left;border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:18px">' +
      '<div class="flex between" style="margin-bottom:8px"><span class="muted">Price / person</span><b>' + inr(summary.unit) + '</b></div>' +
      '<div class="flex between" style="margin-bottom:8px"><span class="muted">People</span><b>× ' + summary.people + '</b></div>' +
      '<div class="flex between" style="border-top:1px solid var(--line);padding-top:8px"><span><b>Total</b></span><b style="color:var(--orange);font-size:1.15rem">' + inr(summary.total) + '</b></div>' +
      '</div>' +
      '<button class="btn btn-primary btn-block btn-lg" id="payProceed"><i class="fa-solid fa-lock"></i> Pay with PhonePe</button>' +
      '<p class="muted" style="font-size:.78rem;margin-top:10px">UPI · QR · Net banking · Credit / Debit card</p>' +
      '</div>';
    document.body.appendChild(m);
    function close() { m.classList.remove('open'); m.remove(); }
    m.addEventListener('click', function (e) {
      if (e.target === m || e.target.closest('[data-close]')) close();
    });
    var proceed = m.querySelector('#payProceed');
    proceed.addEventListener('click', function () {
      proceed.disabled = true;
      proceed.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Opening PhonePe…';
      onConfirm(function fail(msg) {
        proceed.disabled = false;
        proceed.innerHTML = '<i class="fa-solid fa-lock"></i> Pay with PhonePe';
        var err = m.querySelector('.pay-err');
        if (!err) {
          err = document.createElement('p');
          err.className = 'pay-err';
          err.style.cssText = 'color:#ff6b7a;font-size:.85rem;margin-top:10px';
          proceed.parentNode.appendChild(err);
        }
        err.textContent = msg || 'Payment could not be started. Please try again.';
      });
    });
  }

  function startPayment(form, btn) {
    var data = collect(form);
    if (!data.name || data.name.length < 2) { status(form, 'Please enter your name.', 'error'); return; }
    if (!EMAIL_RE.test(data.email || '')) { status(form, 'Please enter a valid email address.', 'error'); return; }
    var people = Math.max(1, parseInt(data.people, 10) || 1);
    var unit = parseInt(btn.getAttribute('data-unit'), 10) || 0;

    payModal(
      { trek: data.trek || data.subject || 'Trek booking', unit: unit, people: people, total: unit * people },
      function (fail) {
        fetch('/api/payment?action=initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slug: data.slug,
            people: people,
            name: data.name,
            email: data.email,
            phone: data.phone,
            city: data.city,
            tShirtSize: data.tShirtSize,
            emergencyContact: data.emergencyContact,
            message: data.message,
            website: data.website,
          }),
        })
          .then(function (r) { return r.json().catch(function () { return {}; }); })
          .then(function (res) {
            if (res && res.ok && res.redirectUrl) {
              window.location.href = res.redirectUrl;
            } else {
              fail((res && res.error) || 'Payment could not be started.');
            }
          })
          .catch(function () { fail('Network error. Please try again.'); });
      }
    );
  }

  document.addEventListener('click', function (e) {
    var payBtn = e.target.closest ? e.target.closest('[data-pay-now]') : null;
    if (!payBtn) return;
    var form = payBtn.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    startPayment(form, payBtn);
  });

  function boot() {
    wireForms(document);
    // Reward modal close.
    const modal = document.getElementById('rewardModal');
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal || e.target.closest('.modal-close') || e.target.closest('[data-close]')) {
          modal.classList.remove('open');
        }
      });
    }
  }
  if (document.readyState !== 'loading') boot();
  else document.addEventListener('DOMContentLoaded', boot);
})();
