# frozen_string_literal: true

# The orders controller of the shop fixture. The specs check that `create` starts on line 42.
class OrdersController < ActionController::Base
  # The comments below keep `create` on line 42.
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
  #
  #
  #
  #
  def index = render(html: "<p>Orders</p>")

  def create
    PaymentService.new.charge(total: 30, paid: params[:paid] == "1")
    head :created
  end
end
