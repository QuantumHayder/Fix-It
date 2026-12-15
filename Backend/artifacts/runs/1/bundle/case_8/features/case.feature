Feature: Verify the 'Cart' link is accessible and functional
  Scenario: Verify the 'Cart' link is accessible and functional
    Given I navigate to the website
    When I click the "Cart" link
    Then I should be redirected to the cart page with the title 'Cart'