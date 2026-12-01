# frozen_string_literal: true

require "zlib"

# The Benchdog core.
module Benchdog
  # Flipper's bucket function: crc32(text) mod 100000 (SPEC section 7.1).
  def self.bucket(text)
    Zlib.crc32(text.to_s.encode("UTF-8")) % 100_000
  end
end
