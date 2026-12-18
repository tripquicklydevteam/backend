/* =========================================================
   Enquiry page (/enquiry)
   City lists, dates, guest picker and phone digits are handled by common.js.
   This file switches the fields for the 3 enquiry types and checks the form.
     Tour    : Name, Phone, Starting City, Going City, Start / End Date, Guest
     Hotel   : Name, Phone, Location, Start / End Date, Guest
     General : Name, Phone, Write Your Query
   Open a type straight from a link: /enquiry?type=hotel (tour | hotel | general)
   ========================================================= */
$(function () {
  'use strict';

  var $form = $('.enquiry-form'),
      $trip = $form.find('.trip-fields'),
      $start = $trip.find('.start-field'),
      $going = $trip.find('.going-field'),
      $query = $form.find('.query-fields'),
      $msg = $form.find('.enquiry-msg');

  var START = {
    tour:  { label: 'Starting City', name: 'from', question: 'Where are you starting from?' },
    hotel: { label: 'Location', name: 'location', question: 'Which city or area?' }
  };

  function message(type, text) {
    $msg.removeClass('success error').addClass(type || '').text(text || '');
  }

  function setType(type) {
    if (!/^(tour|hotel|general)$/.test(type)) { type = 'tour'; }
    $('body').trigger('click');                       // close any open dropdown (common.js)
    message();

    var isGeneral = type === 'general';
    $form.toggleClass('is-hotel', type === 'hotel');
    $form.find('.enquiry-type label').each(function () {
      $(this).toggleClass('active', $(this).find('input').val() === type);
    });

    // Trip details: shown for Tour + Hotel. Hidden blocks are disabled so they are not sent.
    $trip.prop('hidden', isGeneral).find('input').prop('disabled', isGeneral);
    $query.prop('hidden', !isGeneral).find('textarea').prop('disabled', !isGeneral);

    // Going City only for Tour. Taken out of the row (not just hidden) so the
    // field layout and dividers stay right with 4 fields.
    if (type === 'tour') {
      if (!$going.parent().length) { $going.insertAfter($start); }
    } else {
      $going.detach();
    }

    // "Starting City" <-> "Location"
    var s = START[type === 'hotel' ? 'hotel' : 'tour'];
    $start.find('.start-label').text(s.label);
    $start.find('.search-value').attr('name', s.name);
    $start.find('.start-question').text(s.question);
  }

  $form.on('change', 'input[name="type"]', function () { setType(this.value); });

  // Type from the link (?type=hotel), otherwise the checked radio
  var urlType = new URLSearchParams(window.location.search).get('type');
  if (urlType && $form.find('input[name="type"][value="' + urlType + '"]').length) {
    $form.find('input[name="type"][value="' + urlType + '"]').prop('checked', true);
  }
  setType($form.find('input[name="type"]:checked').val());

  /* ---------- Submit ---------- */
  $form.on('input', 'input, textarea', function () {
    if ($msg.hasClass('error')) { message(); }
  });

  $form.on('submit', function (e) {
    e.preventDefault();
    var $name = $form.find('#e-name'),
        $phone = $form.find('#e-phone'),
        $text = $form.find('#e-query'),
        name = String($name.val()).trim(),
        phone = String($phone.val()).trim();

    if (!name) {
      message('error', 'Please enter your name.');
      $name.trigger('focus');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(phone)) {
      message('error', 'Please enter a valid 10-digit mobile number.');
      $phone.trigger('focus');
      return;
    }
    if (!$text.prop('disabled') && !String($text.val()).trim()) {
      message('error', 'Please write your query.');
      $text.trigger('focus');
      return;
    }

    // Saved in the admin under Enquiries → Contact messages (js/forms.js).
    var $btn = $form.find('.search-btn').prop('disabled', true);
    message('', 'Sending…');
    TQForms.send($form, { form: 'enquiry' }).done(function () {
      message('success', 'Thank you, ' + name + '! Our travel expert will call you on +91 ' + phone + ' soon.');
      $name.val('');
      $phone.val('');
      $text.val('');
    }).fail(function (text) {
      message('error', text);
    }).always(function () { $btn.prop('disabled', false); });
  });
});
