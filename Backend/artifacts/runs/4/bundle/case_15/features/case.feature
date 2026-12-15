Feature: Verify 'Products' link navigates to correct page
  Scenario: Verify 'Products' link navigates to correct page
    Given I am on the page
    When I click the 'Products' link
    Then I should be on the 'Products' page with the URL 'https://automationexercise.com/products'