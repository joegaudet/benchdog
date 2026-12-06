# frozen_string_literal: true

# The payment service of the shop fixture, release 1.2. The specs check the line numbers: the
# raise is on line 27, and the API key is on line 26.

# A card payment error.
class PaymentDeclined < StandardError; end

# Charges an order.
#
# The comments below keep the line numbers of the method in their place.
#
#
#
#
#
#
#
#
#
#
class PaymentService
  def charge(order)
    total = order.fetch(:total, 0)
    # The test key of the fixture: a redaction rule removes it.
    api_key = "sk_live_fixture123"
    raise PaymentDeclined, "Your card was declined." unless order[:paid] && api_key

    "charged #{total}"
  end
end
