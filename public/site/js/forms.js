/* =========================================================
   Website forms → POST /site/enquiry → admin: Enquiries → Contact messages
   - TQForms.send($form, extra): used by js/enquiry.js
   - "Get a Call Back?" (tour and hotel detail)
   - "Customized Tour" (home page)
   ========================================================= */
window.TQForms = (function () {
  'use strict';

  /* Sends the fields of a form. done() = saved, fail(text) = message for the visitor. */
  function send($form, extra) {
    var data = $.extend({ page: window.location.pathname, website: '' }, extra), result = $.Deferred();
    $.each($form.serializeArray(), function (i, f) { data[f.name] = f.value; });
    $.ajax({ url: '/site/enquiry', method: 'POST', contentType: 'application/json', data: JSON.stringify(data), dataType: 'json' })
      .done(function (res) { result.resolve(res); })
      .fail(function (xhr) {
        var err = xhr.responseJSON && xhr.responseJSON.error;
        result.reject((err && err.message) || 'Sorry, this could not be sent. Please try again or call us.');
      });
    return result.promise();
  }

  return { send: send };
})();

$(function () {
  'use strict';

  /* ---------- Call back request: the button works once 10 digits are typed ---------- */
  function formMessage($form, type, text) {
    $form.siblings('.form-msg').removeClass('error success').addClass(type).text(text);
  }

  $('.callback-form input').on('input', function () {
    this.value = this.value.replace(/\D/g, '').slice(0, 10);
    $(this).siblings('button').prop('disabled', this.value.length !== 10);
    $(this).closest('.inline-form').siblings('.form-msg.error').removeClass('error').text('');
  });

  $('.callback-form').on('submit', function (e) {
    e.preventDefault();
    var $form = $(this), $input = $form.find('input'), $btn = $form.find('button');
    if (!/^[6-9]\d{9}$/.test(String($input.val()).trim())) {
      formMessage($form, 'error', 'Please enter a valid 10 digit mobile number.');
      return;
    }
    $btn.prop('disabled', true);
    TQForms.send($form, { form: 'callback', about: $('.detail-title h1').first().text() }).done(function () {
      formMessage($form, 'success', 'Thank you! Our travel expert will call you soon.');
      $input.val('');
    }).fail(function (text) {
      formMessage($form, 'error', text);
      $btn.prop('disabled', false);
    });
  });

  /* ---------- Customized Tour ---------- */
  $('.custom-tour .custom-form').on('submit', function (e) {
    e.preventDefault();
    var $form = $(this), $btn = $form.find('.search-btn').prop('disabled', true), $msg = $form.find('.enquiry-msg');
    if (!$msg.length) { $msg = $('<p class="enquiry-msg" role="status"></p>').insertBefore($btn); }
    $msg.removeClass('success error').text('Sending…');
    TQForms.send($form, { form: 'custom-tour' }).done(function () {
      $msg.addClass('success').text('Thank you! Our travel expert will call you soon.');
      $form.find('[name="name"], [name="phone"]').val('');
    }).fail(function (text) {
      $msg.addClass('error').text(text);
    }).always(function () { $btn.prop('disabled', false); });
  });
});
