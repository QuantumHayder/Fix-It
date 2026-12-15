Feature: Verify 'Cart' link navigates to correct page
  Scenario: Verify 'Cart' link navigates to correct page
    Given I am on the page
    When I click the 'Cart' link
    Then I should be on the 'Cart' page with the URL 'https://automationexercise.com/view_cart'