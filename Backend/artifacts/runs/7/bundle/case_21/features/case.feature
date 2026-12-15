Feature: Verify 'Cart' link navigates to correct page
  Scenario: Verify 'Cart' link navigates to correct page
    Given I am on the page
    When I click the 'Cart' link
    Then I should be redirected to 'https://automationexercise.com/view_cart'